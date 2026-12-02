"""Carry-forward rows are committed together with the newly generated rows.

The status endpoint treats any committed ``feedback_item`` row for a draft as
a finished debrief. If the reused (carried-forward) rows are committed before
the Bedrock call, the student sees a partial debrief, and a job that then
fails leaves those rows behind. These tests drive the real
``_persist_carried_forward_items`` and ``insert_feedback_items`` against a
connection that records every statement, commit, and rollback in order with
the model calls and the debriefReady publish.
"""
from __future__ import annotations

import copy
import json
import os
import sys
from datetime import datetime, timezone
from typing import Any, Callable

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import handler  # noqa: E402
from wren_engine.carry_forward import (  # noqa: E402
    CachedFeedbackItem,
    CacheKey,
    ConfigSnapshot,
)
from wren_engine.output_guardrail import ValidatedFeedbackItem  # noqa: E402


# --------------------------------------------------------------------------- #
# Fixtures                                                                    #
# --------------------------------------------------------------------------- #

CATEGORY_NAMES: tuple[str, ...] = (
    "Citations",
    "Tone",
    "Consistency",
    "Spelling/Grammar",
    "Organization",
    "Clarity",
)
CATEGORY_IDS: tuple[str, ...] = tuple(
    f"a1a1a1a1-0000-4000-8000-00000000000{n}" for n in range(1, 7)
)
ID = dict(zip(CATEGORY_NAMES, CATEGORY_IDS))
SG = ID["Spelling/Grammar"]
SELECTION: list[str] = [
    ID["Spelling/Grammar"],
    ID["Citations"],
    ID["Tone"],
    ID["Clarity"],
    ID["Consistency"],
]

# Distinct paragraph texts so fingerprints map to a single index each.
CF_SEGMENTS: list[dict[str, Any]] = [
    {"text": f"Paragraph {i} explains why the duty of care applies to scenario {i}."}
    for i in range(4)
]
_GENERATED_AT = datetime(2024, 1, 1, tzinfo=timezone.utc)
_FILL_HEADER = "Categories that still need a strength item:\n"


def _para_fp(paragraph: int) -> str:
    text = CF_SEGMENTS[paragraph]["text"]
    return handler.compute_anchor_fingerprint(text, 0, len(text)).text_hash


def _config() -> dict[str, Any]:
    return {
        "category_priority": list(SELECTION),
        "density": "medium",
        "tone": "supportive",
        "type_prompt_text": "Review this legal memorandum.",
        "density_description": "",
        "updated_at": None,
    }


def _meta() -> dict[str, Any]:
    return {
        "name": "Legal Memorandum",
        "category_ids": list(CATEGORY_IDS),
        "category_names": list(CATEGORY_NAMES),
        "category_guidance": {},
    }


def cf_inline(cid: str, paragraph: int, snap: ConfigSnapshot) -> CachedFeedbackItem:
    return CachedFeedbackItem(
        item=ValidatedFeedbackItem(
            category=cid,
            question=f"Can you find other places where issue p{paragraph} appears?",
            anchor={"paragraph": paragraph, "start": 0, "end": 9},
        ),
        cache_key=CacheKey(
            span_fingerprint=_para_fp(paragraph),
            config_hash=snap.config_hash,
            is_structural=False,
        ),
        generated_at=_GENERATED_AT,
        config_snapshot=snap,
        kind="inline",
    )


def cf_strength(cid: str, paragraph: int, snap: ConfigSnapshot) -> CachedFeedbackItem:
    return CachedFeedbackItem(
        item=ValidatedFeedbackItem(
            category=cid,
            question="How could you keep this precision throughout?",
            anchor={"paragraph": paragraph, "start": 0, "end": 9},
            positive_note="Your spelling is consistently careful.",
        ),
        cache_key=CacheKey(
            span_fingerprint=_para_fp(paragraph),
            config_hash=snap.config_hash,
            is_structural=False,
        ),
        generated_at=_GENERATED_AT,
        config_snapshot=snap,
        kind="strength",
    )


def strength(cid: str, tag: str = "", paragraph: int = 0) -> dict[str, Any]:
    return {
        "error_category_id": cid,
        "kind": "strength",
        "question_text": f"How could you apply this strength {tag}elsewhere in the memo?",
        "positive_note": "Your handling of this point is precise and well supported.",
        "anchor": {"paragraphIndex": paragraph, "quotedText": CF_SEGMENTS[paragraph]["text"]},
    }


def inline(cid: str, tag: str, paragraph: int = 0) -> dict[str, Any]:
    return {
        "error_category_id": cid,
        "kind": "inline",
        "question_text": f"Can you find other places where issue {tag} appears in your draft?",
        "positive_note": None,
        "anchor": {"paragraphIndex": paragraph, "quotedText": CF_SEGMENTS[paragraph]["text"]},
    }


def _requested_fill_categories(prompt: str) -> list[str]:
    after = prompt.split(_FILL_HEADER, 1)[1]
    wanted: list[str] = []
    for line in after.split("\n"):
        if not line.startswith("  "):
            break
        wanted.append(line.strip().partition(":")[0].strip())
    return wanted


# --------------------------------------------------------------------------- #
# Recording connection and harness                                            #
# --------------------------------------------------------------------------- #


class _RecordingCursor:
    def __init__(self, events: list[tuple[str, Any]]) -> None:
        self._events = events

    def __enter__(self) -> "_RecordingCursor":
        return self

    def __exit__(self, *exc: Any) -> None:
        return None

    def execute(self, sql: str, params: Any = None) -> None:
        self._events.append(("sql", " ".join(sql.split())))

    def executemany(self, sql: str, params: Any = None) -> None:
        self._events.append(("sql", " ".join(sql.split())))

    def fetchone(self) -> None:
        return None

    def fetchall(self) -> list[Any]:
        return []


class _RecordingConn:
    def __init__(self, events: list[tuple[str, Any]]) -> None:
        self._events = events

    def cursor(self) -> _RecordingCursor:
        return _RecordingCursor(self._events)

    def commit(self) -> None:
        self._events.append(("commit", None))

    def rollback(self) -> None:
        self._events.append(("rollback", None))

    def close(self) -> None:
        pass


PriorFactory = Callable[[ConfigSnapshot], list[CachedFeedbackItem]]


def run_job(
    monkeypatch: pytest.MonkeyPatch,
    *,
    prior_factory: PriorFactory,
    model_output: str = "[]",
    stop_reason: str = "end_turn",
    events: list[tuple[str, Any]] | None = None,
) -> list[tuple[str, Any]]:
    """Run one job; ``events`` (if given) is filled even when the job raises."""
    events = events if events is not None else []
    conn = _RecordingConn(events)

    def fake_cached(structured, cfg, *, max_tokens=None, workload="feedback_primary"):
        events.append(("bedrock", workload))
        return model_output, stop_reason

    def fake_invoke(prompt, cfg, *, max_tokens=None, workload="feedback_primary"):
        events.append(("bedrock", workload))
        if workload == "strength_fill":
            wanted = _requested_fill_categories(prompt)
            return json.dumps([strength(cid, f"fill-{cid[-1]} ") for cid in wanted]), "end_turn"
        return "[]", "end_turn"

    monkeypatch.setattr(handler, "validate_job_binding", lambda *a, **k: None)
    monkeypatch.setattr(handler, "get_db_connection", lambda: conn)
    monkeypatch.setattr(handler, "load_prompt_config", lambda _wt, _c: _config())
    monkeypatch.setattr(handler, "load_document_type_meta", lambda _wt, _c: _meta())
    monkeypatch.setattr(handler, "load_department_prompt", lambda _wt, _c: "")
    monkeypatch.setattr(handler, "load_draft_segments", lambda _d, _c: copy.deepcopy(CF_SEGMENTS))
    monkeypatch.setattr(handler, "load_draft_footnotes", lambda _d, _c: [])
    monkeypatch.setattr(handler, "load_draft_page_regions", lambda _d, _c: handler.PageRegions())
    monkeypatch.setattr(handler, "load_reference_material", lambda _wt: [])
    monkeypatch.setattr(
        handler,
        "_load_prior_cached_items",
        lambda _doc, _draft, snap, _c: (prior_factory(snap), copy.deepcopy(CF_SEGMENTS)),
    )
    monkeypatch.setattr(handler, "invoke_bedrock_cached", fake_cached)
    monkeypatch.setattr(handler, "invoke_bedrock", fake_invoke)
    monkeypatch.setattr(handler, "persist_resolution_status", lambda *a, **k: None)
    monkeypatch.setattr(handler, "_check_quote_coverage", lambda *a, **k: (True, True))
    monkeypatch.setattr(handler, "update_aggregate_counters", lambda *a, **k: None)
    monkeypatch.setattr(
        handler, "publish_debrief_ready", lambda _doc, _draft, n: events.append(("publish", n))
    )

    handler.process_feedback_request("job-1", "doc-1", "draft-1", "user-1", "doctype-legal-memo")
    return events


def _index(events: list[tuple[str, Any]], kind: str, value: Any = None) -> int:
    for i, (k, v) in enumerate(events):
        if k == kind and (value is None or v == value):
            return i
    raise AssertionError(f"no {kind}={value!r} event in {events}")


def _sql_indices(events: list[tuple[str, Any]], prefix: str) -> list[int]:
    return [i for i, (k, v) in enumerate(events) if k == "sql" and v.startswith(prefix)]


def _commits(events: list[tuple[str, Any]]) -> list[int]:
    return [i for i, (k, _) in enumerate(events) if k == "commit"]


def _partial_prior(snap: ConfigSnapshot) -> list[CachedFeedbackItem]:
    """Prior items cover paragraphs 0-1 of 4, so 2-3 are new spans."""
    return [cf_strength(SG, 0, snap), cf_inline(SG, 0, snap), cf_inline(SG, 1, snap)]


# --------------------------------------------------------------------------- #
# Partial path                                                                #
# --------------------------------------------------------------------------- #


def test_partial_path_commits_reused_and_new_rows_after_the_model_call(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    model_items = [strength(cid, f"{k} ", 2) for k, cid in enumerate(SELECTION)]
    model_items += [inline(ID["Tone"], "tone-2", 2), inline(ID["Clarity"], "clarity-3", 3)]

    events = run_job(
        monkeypatch, prior_factory=_partial_prior, model_output=json.dumps(model_items)
    )

    primary = _index(events, "bedrock", "feedback_primary")
    commits = _commits(events)
    assert commits, events
    first_commit = commits[0]
    assert primary < first_commit

    deletes = _sql_indices(events, "DELETE FROM feedback_item")
    inserts = _sql_indices(events, "INSERT INTO feedback_item")
    assert len(deletes) == 1
    # 3 carried-forward rows plus at least one new row.
    assert len(inserts) > 3
    assert all(primary < i < first_commit for i in deletes + inserts)
    assert _index(events, "publish") > first_commit


def test_partial_path_with_no_generated_items_commits_nothing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    events: list[tuple[str, Any]] = []
    with pytest.raises(RuntimeError):
        run_job(
            monkeypatch,
            prior_factory=_partial_prior,
            model_output="[]",
            stop_reason="end_turn",
            events=events,
        )

    assert ("bedrock", "feedback_primary") in events
    assert _commits(events) == []


# --------------------------------------------------------------------------- #
# Fast path (every paragraph covered, no primary call)                        #
# --------------------------------------------------------------------------- #


def _all_paragraphs_prior(snap: ConfigSnapshot) -> list[CachedFeedbackItem]:
    return [cf_strength(SG, 0, snap)] + [cf_inline(SG, p, snap) for p in range(len(CF_SEGMENTS))]


def test_fast_path_commits_reused_rows_with_the_strength_fill_rows(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    events = run_job(monkeypatch, prior_factory=_all_paragraphs_prior)

    assert ("bedrock", "feedback_primary") not in events
    fill = _index(events, "bedrock", "strength_fill")
    publish = _index(events, "publish")
    commits_before_publish = [c for c in _commits(events) if c < publish]
    assert len(commits_before_publish) == 1
    commit = commits_before_publish[0]
    assert fill < commit

    inserts = _sql_indices(events, "INSERT INTO feedback_item")
    # 5 carried-forward rows plus one fill-in strength per uncovered category.
    assert len(inserts) == 5 + (len(SELECTION) - 1)
    assert all(fill < i < commit for i in inserts)
    assert all(fill < i < commit for i in _sql_indices(events, "DELETE FROM feedback_item"))


def test_fast_path_without_fill_in_commits_once(monkeypatch: pytest.MonkeyPatch) -> None:
    def covered_prior(snap: ConfigSnapshot) -> list[CachedFeedbackItem]:
        return _all_paragraphs_prior(snap) + [
            cf_strength(cid, 0, snap) for cid in SELECTION if cid != SG
        ]

    events = run_job(monkeypatch, prior_factory=covered_prior)

    assert not any(k == "bedrock" for k, _ in events)
    commits = _commits(events)
    assert len(commits) == 1
    inserts = _sql_indices(events, "INSERT INTO feedback_item")
    assert len(inserts) == 5 + (len(SELECTION) - 1)
    assert all(i < commits[0] for i in inserts)
    assert _index(events, "publish") > commits[0]
