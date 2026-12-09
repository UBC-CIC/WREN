"""Output budgets that keep a debrief Bedrock call from running for minutes.

Long drafts were slow when the engine asked Claude for up to 16k output
tokens. These helpers size ``max_tokens`` from the number of items the
debrief is expected to contain.
"""
from __future__ import annotations

__all__ = [
    "DEBRIEF_TOKENS_PER_ITEM",
    "MIN_DEBRIEF_MAX_TOKENS",
    "MAX_DEBRIEF_MAX_TOKENS",
    "debrief_max_tokens",
    "strength_fill_max_tokens",
]

MIN_DEBRIEF_MAX_TOKENS = 2560
MAX_DEBRIEF_MAX_TOKENS = 6144
# Tokens budgeted per feedback item. Observed production cost is ~230
# tokens/item (~850 chars at ~3.72 chars/token); 300 leaves ~30% headroom.
DEBRIEF_TOKENS_PER_ITEM = 300
_BUDGET_OVERHEAD_TOKENS = 200
_MIN_STRENGTH_FILL_MAX_TOKENS = 2048


def debrief_max_tokens(*, inline_cap: int, category_count: int) -> int:
    """Size the Bedrock output budget from the item cap, not a 16k ceiling.

    ``estimated_items`` is the inline density cap, one strength per enabled
    category, and about two structural items. Production items (UUID,
    ``question_text``, ``positive_note``, verbatim anchor quote) cost about
    850 chars, or ~230 tokens at the observed ~3.72 chars/token.
    ``DEBRIEF_TOKENS_PER_ITEM`` (300) adds ~30% headroom over that. The result
    is clamped to ``[MIN_DEBRIEF_MAX_TOKENS, MAX_DEBRIEF_MAX_TOKENS]``.
    """
    estimated_items = max(1, inline_cap) + max(category_count, 1) + 2
    return min(
        MAX_DEBRIEF_MAX_TOKENS,
        max(
            MIN_DEBRIEF_MAX_TOKENS,
            estimated_items * DEBRIEF_TOKENS_PER_ITEM + _BUDGET_OVERHEAD_TOKENS,
        ),
    )


def strength_fill_max_tokens(missing_count: int) -> int:
    """Output budget for the strength fill-in call.

    Scales with the number of categories still missing a strength, never
    drops below the historical 2048, and never exceeds
    ``MAX_DEBRIEF_MAX_TOKENS``.
    """
    return min(
        MAX_DEBRIEF_MAX_TOKENS,
        max(
            _MIN_STRENGTH_FILL_MAX_TOKENS,
            missing_count * DEBRIEF_TOKENS_PER_ITEM + _BUDGET_OVERHEAD_TOKENS,
        ),
    )
