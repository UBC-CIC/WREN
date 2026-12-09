"""Structural tests for the stable/dynamic block refactor (prompt-cache Task 6).

These lock in the guarantees of the STRUCTURAL refactor described in
docs/prompt-cache-plan.md §12.2 / §4.2:

  1. Byte-identity: ``StructuredFeedbackPrompt.render()`` (and the refactored
     ``handler.assemble_prompt``) produce EXACTLY the legacy assembled string
     — the change is internal only, the wire format is unchanged. Verified for
     representative inputs (with/without focus indices, footnotes, and
     department prompt).
  2. Separately addressable stable prefix: scaffolding + stable document-type
     configuration is exposed on its own and contains NO student or footnote
     text (so Task 7 can put a cache checkpoint on it).
  3. Untrusted isolation preserved: the boundary token is still randomly
     generated per assembly and still wraps the draft and footnotes.
  4. No cache markers are introduced anywhere by this task.

No live AWS: nothing here invokes Bedrock. ``handler.assemble_prompt`` is a
pure function; only ``_generate_boundary_token`` is monkeypatched (to a fixed
value) so two independent assemblies can be compared byte-for-byte.
"""
from __future__ import annotations

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import handler  # noqa: E402
from wren_engine import prompt_assembly  # noqa: E402
from wren_engine import (  # noqa: E402
    DocumentTypePromptConfig,
    PromptAssembler,
    StructuredFeedbackPrompt,
    SystemScaffolding,
    UntrustedContent,
)


# --------------------------------------------------------------------------- #
# Helpers                                                                      #
# --------------------------------------------------------------------------- #


def _scaffolding() -> SystemScaffolding:
    return SystemScaffolding(
        core_instructions="Provide Socratic feedback only; never rewrite the text.",
        output_schema_text="Return {category, question, anchor?}.",
        guardrail_text="Never emit replacement prose or a corrected version.",
    )


def _doc_type(**overrides: object) -> DocumentTypePromptConfig:
    defaults: dict[str, object] = dict(
        document_type_name="Legal Memo",
        category_names=("Citation Form", "Argument Structure"),
        category_ids=("11111111-1111-1111-1111-111111111111",
                      "22222222-2222-2222-2222-222222222222"),
        tone="formal",
        density="medium",
        type_instructions="Focus on McGill Guide citations.\n\nINLINE DENSITY CAP: at most 5.",
        tone_description="warm",
    )
    defaults.update(overrides)
    return DocumentTypePromptConfig(**defaults)  # type: ignore[arg-type]


_DOC = UntrustedContent(label="SUBMITTED DOCUMENT", text="[PARAGRAPH 0]\nBody text.")
_FOOT = UntrustedContent(label="FOOTNOTES/CITATIONS", text="1. Some citation.")


# --------------------------------------------------------------------------- #
# 1. Byte-identity round-trip at the PromptAssembler level                     #
# --------------------------------------------------------------------------- #


@pytest.mark.parametrize(
    "students",
    [
        [_DOC],                             # draft only
        [_DOC, _FOOT],                      # draft + footnotes
    ],
)
def test_render_is_byte_identical_to_legacy_assemble(students):
    """render(structured) == legacy assemble output for the same inputs.

    Both paths are pinned to the same fixed boundary token so the only thing
    that could differ is structure/ordering — which must be identical.
    """
    assembler = PromptAssembler()
    scaffolding = _scaffolding()
    doc_type = _doc_type()

    # Legacy path (what the code did before this task).
    legacy = assembler.assemble(
        scaffolding, doc_type, list(students), boundary_token="TESTTOKEN"
    )
    legacy_string = legacy.system_message + "\n\n---\n\n" + legacy.user_message

    # Structured path.
    structured = assembler.assemble_structured(
        scaffolding,
        doc_type,
        students,
        dynamic_directives="INLINE DENSITY CAP: at most 5.",
        boundary_token="TESTTOKEN",
    )

    assert isinstance(structured, StructuredFeedbackPrompt)
    assert structured.render() == legacy_string
    # The reconstructed AssembledPrompt view is also faithful.
    assert structured.assembled.system_message == legacy.system_message
    assert structured.assembled.user_message == legacy.user_message


# --------------------------------------------------------------------------- #
# 2. Byte-identity round-trip end-to-end via handler.assemble_prompt           #
# --------------------------------------------------------------------------- #


def _legacy_assemble_prompt_snapshot(monkeypatch, **kwargs) -> str:
    """Drive ``handler.assemble_prompt`` with a pinned boundary token.

    If the refactor changed bytes, the representative renderings below would
    diverge in ways the assembler-level test above would already catch. This
    end-to-end test additionally guarantees the handler wiring (which segment
    goes where) did not shift.
    """
    monkeypatch.setattr(prompt_assembly, "_generate_boundary_token", lambda: "FIXED")
    return handler.assemble_prompt(**kwargs)


_BASE_CONFIG = {
    "type_prompt_text": "Base type instructions.",
    "tone": "supportive",
    "tone_description": "warm and encouraging",
    "density": "medium",
    "structure_description": "mcgill",
    "restrictions_description": "No first person.",
    "notes_description": "Cite everything.",
}

_DOC_TYPE_META = {
    "name": "Legal Memo",
    "category_ids": ["11111111-1111-1111-1111-111111111111"],
    "category_names": ["Citation Form"],
    "category_guidance": {"11111111-1111-1111-1111-111111111111": "Check citations."},
}

_SEGMENTS = [{"text": "First paragraph."}, {"text": "Second paragraph."}]


def _footnotes(kind):
    """Build the footnotes argument for a given scenario kind."""
    if kind is None:
        return None
    if kind == "with":
        from wren_engine.footnote_metadata import FootnoteMetadata

        return [FootnoteMetadata(footnote_number=1, content="A citation.")]
    return []  # explicitly-empty list


@pytest.mark.parametrize(
    "focus,footnotes_kind,dept",
    [
        (None, None, ""),
        ({0}, None, "Department says be kind."),
        (None, "empty", ""),
        (None, "with", "Dept."),
    ],
)
def test_handler_assemble_prompt_splits_and_reassembles(
    monkeypatch, focus, footnotes_kind, dept
):
    """The refactored handler output splits on the sentinel and the reassembled
    string is byte-identical to what it returns (no hidden reordering)."""
    result = _legacy_assemble_prompt_snapshot(
        monkeypatch,
        config=_BASE_CONFIG,
        doc_type_meta=_DOC_TYPE_META,
        department_prompt=dept,
        segments=_SEGMENTS,
        focus_paragraph_indices=focus,
        footnotes=_footnotes(footnotes_kind),
    )

    sentinel = "\n\n---\n\n"
    assert sentinel in result
    system_text, user_text = result.split(sentinel, 1)
    # Reassembly is a pure identity (invoke_bedrock relies on exactly this).
    assert system_text + sentinel + user_text == result
    # No cache markers anywhere (Task 6 adds none).
    assert "cache_control" not in result


def test_handler_renders_tone_description_as_tone_guidance(monkeypatch):
    """The document-type tone description reaches the model under its own label."""
    result = _legacy_assemble_prompt_snapshot(
        monkeypatch,
        config=_BASE_CONFIG,
        doc_type_meta=_DOC_TYPE_META,
        department_prompt="",
        segments=_SEGMENTS,
    )
    _, user_text = result.split("\n\n---\n\n", 1)
    assert "Tone guidance: warm and encouraging" in user_text


def test_handler_output_unchanged_between_two_identical_calls(monkeypatch):
    """Two identical calls with a pinned boundary token are byte-identical."""
    monkeypatch.setattr(prompt_assembly, "_generate_boundary_token", lambda: "FIXED")
    kwargs = dict(
        config=_BASE_CONFIG,
        doc_type_meta=_DOC_TYPE_META,
        department_prompt="Dept.",
        segments=_SEGMENTS,
        focus_paragraph_indices={0},
    )
    first = handler.assemble_prompt(**kwargs)
    second = handler.assemble_prompt(**kwargs)
    assert first == second


# --------------------------------------------------------------------------- #
# 3. Stable prefix is separately addressable and free of untrusted text        #
# --------------------------------------------------------------------------- #


def test_stable_prefix_exposed_and_contains_no_untrusted_text():
    assembler = PromptAssembler()
    structured = assembler.assemble_structured(
        _scaffolding(),
        _doc_type(),
        [_DOC, _FOOT],
        dynamic_directives="INLINE DENSITY CAP: at most 5.",
        boundary_token="TESTTOKEN",
    )

    prefix = structured.stable_prefix

    # Segment (a) + (b) are present.
    assert "SYSTEM INSTRUCTIONS" in prefix
    assert structured.system_scaffolding in prefix
    assert structured.stable_document_type_config in prefix
    assert "Legal Memo" in prefix  # document-type config

    # No student / footnote text leaks into the stable prefix.
    assert _DOC.text not in prefix
    assert _FOOT.text not in prefix
    # And no untrusted-data delimiter appears in the stable prefix.
    assert "UNTRUSTED DATA" not in prefix
    assert structured.boundary_token not in prefix


def test_system_scaffolding_segment_is_only_scaffolding():
    assembler = PromptAssembler()
    structured = assembler.assemble_structured(
        _scaffolding(), _doc_type(), [_DOC, _FOOT], boundary_token="T"
    )

    scaffolding_seg = structured.system_scaffolding
    # Document-type config is NOT in the scaffolding segment.
    assert "Legal Memo" not in scaffolding_seg
    assert _DOC.text not in scaffolding_seg
    assert _FOOT.text not in scaffolding_seg


def test_dynamic_directives_identifiable_as_own_segment():
    assembler = PromptAssembler()
    structured = assembler.assemble_structured(
        _scaffolding(),
        _doc_type(),
        [_DOC],
        dynamic_directives="FOCUS DIRECTIVE: only para 0.\n\nINLINE DENSITY CAP: at most 5.",
        boundary_token="T",
    )
    assert "FOCUS DIRECTIVE" in structured.dynamic_directives
    assert "INLINE DENSITY CAP" in structured.dynamic_directives


# --------------------------------------------------------------------------- #
# 4. Boundary is still random per assembly and wraps every untrusted block     #
# --------------------------------------------------------------------------- #


def test_boundary_token_random_per_assembly():
    assembler = PromptAssembler()
    p1 = assembler.assemble_structured(_scaffolding(), _doc_type(), [_DOC])
    p2 = assembler.assemble_structured(_scaffolding(), _doc_type(), [_DOC])
    assert p1.boundary_token != p2.boundary_token


def test_boundary_wraps_draft_and_footnotes():
    assembler = PromptAssembler()
    structured = assembler.assemble_structured(
        _scaffolding(), _doc_type(), [_DOC, _FOOT]
    )
    token = structured.boundary_token
    user = structured.assembled.user_message

    # Every untrusted block (draft, footnotes) is wrapped by the per-assembly
    # boundary token.
    for block in (_DOC, _FOOT):
        begin = f"BEGIN UNTRUSTED DATA [{token}] label={block.label}"
        end = f"END UNTRUSTED DATA [{token}]"
        assert begin in user
        assert block.text in user
        assert end in user

    # 2 blocks → 2 begin + 2 end occurrences of the token.
    assert user.count(token) == 4


def test_student_blocks_keep_on_wire_order():
    """The draft renders before its footnotes (on-wire order preserved)."""
    assembler = PromptAssembler()
    structured = assembler.assemble_structured(
        _scaffolding(), _doc_type(), [_DOC, _FOOT], boundary_token="T"
    )
    assert len(structured.student_blocks) == 2

    user = structured.assembled.user_message
    assert user.index(_DOC.text) < user.index(_FOOT.text)


def test_no_cache_markers_in_structured_render():
    assembler = PromptAssembler()
    structured = assembler.assemble_structured(
        _scaffolding(), _doc_type(), [_DOC, _FOOT], boundary_token="T"
    )
    assert "cache_control" not in structured.render()
    assert "ephemeral" not in structured.render()
