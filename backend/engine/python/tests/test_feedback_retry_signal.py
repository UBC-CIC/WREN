"""``handler.handler`` failure handling for feedback jobs.

- A retryable failure shortens the wait before the next SQS attempt
  (60 s, then 120 s) instead of the 16-minute visibility timeout.
- On the last attempt (receive count 3) it publishes debriefReady(itemCount=0)
  so the UI stops waiting, and refunds the debrief slot.
- Non-retryable failures refund only system-side causes (empty draft), never
  a truncated response or a rejected (possibly forged) job.
"""
from __future__ import annotations

import json
import os
import sys
from typing import Any

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import handler  # noqa: E402
from wren_engine.feedback_job_result import (  # noqa: E402
    EmptyDraftFeedbackError,
    JobBindingRejectedError,
    TruncatedFeedbackError,
)

JOB = "11111111-1111-4111-8111-111111111111"
DOC = "22222222-2222-4222-8222-222222222222"
DRAFT = "33333333-3333-4333-8333-333333333333"
USER = "44444444-4444-4444-8444-444444444444"
WTYPE = "55555555-5555-4555-8555-555555555555"
ARN = "arn:aws:sqs:ca-central-1:123456789012:wren-dev-feedback-queue"
QUEUE_URL = "https://sqs.ca-central-1.amazonaws.com/123456789012/wren-dev-feedback-queue"


def _record(receive_count: int | None = 1, *, with_source: bool = True) -> dict[str, Any]:
    record: dict[str, Any] = {
        "body": json.dumps({
            "jobId": JOB,
            "documentId": DOC,
            "draftId": DRAFT,
            "userId": USER,
            "writingTypeId": WTYPE,
        }),
    }
    if with_source:
        record["receiptHandle"] = "rh-1"
        record["eventSourceARN"] = ARN
    if receive_count is not None:
        record["attributes"] = {"ApproximateReceiveCount": str(receive_count)}
    return record


class _Cursor:
    def __init__(self, conn: "_Conn") -> None:
        self._conn = conn

    def __enter__(self) -> "_Cursor":
        return self

    def __exit__(self, *exc: Any) -> None:
        return None

    def execute(self, sql: str, params: Any = None) -> None:
        self._conn.statements.append((" ".join(sql.split()), params))


class _Conn:
    def __init__(self) -> None:
        self.statements: list[tuple[str, Any]] = []
        self.commits = 0

    def cursor(self) -> _Cursor:
        return _Cursor(self)

    def commit(self) -> None:
        self.commits += 1

    def rollback(self) -> None:
        pass

    def close(self) -> None:
        pass


class _Sqs:
    def __init__(self, error: Exception | None = None) -> None:
        self.calls: list[dict[str, Any]] = []
        self._error = error

    def change_message_visibility(self, **kwargs: Any) -> None:
        self.calls.append(kwargs)
        if self._error is not None:
            raise self._error


class _Harness:
    def __init__(self, monkeypatch: pytest.MonkeyPatch, *, sqs_error: Exception | None = None) -> None:
        self.published: list[tuple[str, str, int]] = []
        self.conns: list[_Conn] = []
        self.sqs = _Sqs(sqs_error)
        self.sqs_regions: list[str] = []
        self.error: Exception = RuntimeError("bedrock throttled")
        self.verify = True

        def fake_process(job_id, document_id, draft_id, user_id, writing_type_id, *, on_binding_verified=None):
            if self.verify and on_binding_verified is not None:
                on_binding_verified()
            raise self.error

        def fake_conn() -> _Conn:
            conn = _Conn()
            self.conns.append(conn)
            return conn

        def fake_sqs(region: str) -> _Sqs:
            self.sqs_regions.append(region)
            return self.sqs

        monkeypatch.setattr(handler, "process_feedback_request", fake_process)
        monkeypatch.setattr(
            handler, "publish_debrief_ready", lambda d, dr, n: self.published.append((d, dr, n))
        )
        monkeypatch.setattr(handler, "get_db_connection", fake_conn)
        monkeypatch.setattr(handler, "_get_sqs_client", fake_sqs)

    def refunds(self) -> list[tuple[str, Any]]:
        return [
            stmt
            for conn in self.conns
            for stmt in conn.statements
            if "debrief_generation_count - 1" in stmt[0]
        ]


def test_first_failure_retries_after_60_seconds(monkeypatch: pytest.MonkeyPatch) -> None:
    h = _Harness(monkeypatch)
    with pytest.raises(RuntimeError, match="bedrock throttled"):
        handler.handler({"Records": [_record(1)]}, None)

    assert h.sqs.calls == [
        {"QueueUrl": QUEUE_URL, "ReceiptHandle": "rh-1", "VisibilityTimeout": 60}
    ]
    assert h.sqs_regions == ["ca-central-1"]
    assert h.published == []
    assert h.refunds() == []


def test_second_failure_retries_after_120_seconds(monkeypatch: pytest.MonkeyPatch) -> None:
    h = _Harness(monkeypatch)
    with pytest.raises(RuntimeError):
        handler.handler({"Records": [_record(2)]}, None)

    assert [c["VisibilityTimeout"] for c in h.sqs.calls] == [120]
    assert h.published == []
    assert h.refunds() == []


def test_last_attempt_publishes_zero_and_refunds(monkeypatch: pytest.MonkeyPatch) -> None:
    h = _Harness(monkeypatch)
    with pytest.raises(RuntimeError):
        handler.handler({"Records": [_record(3)]}, None)

    assert h.published == [(DOC, DRAFT, 0)]
    refunds = h.refunds()
    assert len(refunds) == 1
    sql, params = refunds[0]
    assert "debrief_generation_count > 0" in sql
    assert params == (DOC,)
    assert sum(c.commits for c in h.conns) == 1
    assert h.sqs.calls == []


def test_last_attempt_before_binding_check_neither_publishes_nor_refunds(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h = _Harness(monkeypatch)
    h.verify = False
    with pytest.raises(RuntimeError):
        handler.handler({"Records": [_record(3)]}, None)

    assert h.published == []
    assert h.refunds() == []


def test_empty_draft_publishes_zero_and_refunds(monkeypatch: pytest.MonkeyPatch) -> None:
    h = _Harness(monkeypatch)
    h.error = EmptyDraftFeedbackError(f"No segments found for draft {DRAFT}")
    result = handler.handler({"Records": [_record(1)]}, None)

    assert result["statusCode"] == 200
    assert h.published == [(DOC, DRAFT, 0)]
    assert len(h.refunds()) == 1
    assert h.sqs.calls == []


def test_truncated_response_publishes_zero_without_refund(monkeypatch: pytest.MonkeyPatch) -> None:
    h = _Harness(monkeypatch)
    h.error = TruncatedFeedbackError("Bedrock stopped at max_tokens")
    handler.handler({"Records": [_record(1)]}, None)

    assert h.published == [(DOC, DRAFT, 0)]
    assert h.refunds() == []


def test_rejected_job_neither_publishes_nor_refunds(monkeypatch: pytest.MonkeyPatch) -> None:
    h = _Harness(monkeypatch)
    h.verify = False
    h.error = JobBindingRejectedError("draft does not belong to document")
    handler.handler({"Records": [_record(3)]}, None)

    assert h.published == []
    assert h.refunds() == []
    assert h.sqs.calls == []


def test_visibility_call_failure_keeps_original_error(monkeypatch: pytest.MonkeyPatch) -> None:
    h = _Harness(monkeypatch, sqs_error=RuntimeError("sqs unreachable"))
    with pytest.raises(RuntimeError, match="bedrock throttled"):
        handler.handler({"Records": [_record(1)]}, None)

    assert len(h.sqs.calls) == 1


def test_record_without_receipt_or_arn_skips_visibility_call(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h = _Harness(monkeypatch)
    with pytest.raises(RuntimeError):
        handler.handler({"Records": [_record(None, with_source=False)]}, None)

    assert h.sqs.calls == []
    assert h.sqs_regions == []
    assert h.published == []


def test_queue_url_from_arn() -> None:
    assert handler._queue_url_from_arn(ARN) == QUEUE_URL
    assert handler._queue_url_from_arn("arn:aws:sns:ca-central-1:123456789012:topic") is None
    assert handler._queue_url_from_arn("not-an-arn") is None
    assert handler._queue_url_from_arn(None) is None
