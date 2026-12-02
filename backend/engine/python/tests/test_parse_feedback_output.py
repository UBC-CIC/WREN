"""Unit tests for ``handler.parse_feedback_output``.

One malformed item (``question_text: null``, a non-string category id), a
prose preamble before the JSON array, or a truncation right after a nested
object must not discard the complete items in the model response.
"""
from __future__ import annotations

import json
import os
import sys
from typing import Any

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import handler  # noqa: E402

_C1 = "11111111-1111-1111-1111-111111111111"
_C2 = "22222222-2222-2222-2222-222222222222"


def _item(cid: str, question: str, **extra: Any) -> dict[str, Any]:
    item: dict[str, Any] = {"error_category_id": cid, "question_text": question}
    item.update(extra)
    return item


def test_valid_array_is_returned_and_deduplicated() -> None:
    items = [
        _item(_C1, "What does this claim rest on?"),
        _item(_C2, "Which case supports this?"),
        _item(_C1, "  what does this claim rest on?  "),
    ]
    parsed = handler.parse_feedback_output(json.dumps(items))
    assert parsed == items[:2]


def test_null_question_text_skips_only_that_item() -> None:
    raw = json.dumps([
        _item(_C1, "What does this claim rest on?"),
        {"error_category_id": "c2", "question_text": None},
    ])
    parsed = handler.parse_feedback_output(raw)
    assert [p["question_text"] for p in parsed] == ["What does this claim rest on?"]


def test_dict_category_id_skips_only_that_item() -> None:
    raw = json.dumps([
        _item(_C1, "What does this claim rest on?"),
        {"error_category_id": {"id": _C2}, "question_text": "Which case?"},
        _item(_C2, "Which case supports this?"),
    ])
    parsed = handler.parse_feedback_output(raw)
    assert [p["error_category_id"] for p in parsed] == [_C1, _C2]


def test_int_category_id_skips_only_that_item() -> None:
    raw = json.dumps([
        {"error_category_id": 7, "question_text": "Which case?"},
        _item(_C2, "Which case supports this?"),
    ])
    parsed = handler.parse_feedback_output(raw)
    assert [p["error_category_id"] for p in parsed] == [_C2]


def test_truncation_after_nested_object_keeps_complete_items() -> None:
    first = _item(_C1, "What does this claim rest on?", anchor={"paragraphIndex": 0, "quotedText": "The court held"})
    raw = (
        "[" + json.dumps(first) + ", "
        '{"error_category_id": "' + _C2 + '", "anchor": {"paragraphIndex": 1, "quotedText": "x"}'
    )
    parsed = handler.parse_feedback_output(raw)
    assert parsed == [first]


def test_truncation_mid_item_keeps_complete_items() -> None:
    first = _item(_C1, "What does this claim rest on?")
    raw = "[" + json.dumps(first) + ', {"error_category_id": "' + _C2 + '", "question_te'
    parsed = handler.parse_feedback_output(raw)
    assert parsed == [first]


def test_prose_preamble_before_array_is_ignored() -> None:
    items = [_item(_C1, "What does this claim rest on?")]
    raw = "Here is the feedback you asked for:\n" + json.dumps(items)
    assert handler.parse_feedback_output(raw) == items


def test_markdown_fence_is_stripped() -> None:
    items = [_item(_C1, "What does this claim rest on?")]
    raw = "```json\n" + json.dumps(items) + "\n```"
    assert handler.parse_feedback_output(raw) == items


def test_trailing_prose_after_array_is_ignored() -> None:
    items = [_item(_C1, "What does this claim rest on?")]
    raw = json.dumps(items) + "\n\nLet me know if you need more."
    assert handler.parse_feedback_output(raw) == items


def test_non_json_text_returns_empty_list() -> None:
    assert handler.parse_feedback_output("I cannot review this draft.") == []


def test_single_top_level_object_is_wrapped() -> None:
    obj = _item(_C1, "What does this claim rest on?")
    assert handler.parse_feedback_output(json.dumps(obj)) == [obj]
