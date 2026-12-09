"""Per-model ``thinking`` request field and reply-text extraction.

Python mirror of ``backend/feedback/src/bedrockThinking.ts``.

Claude 5 and later models run adaptive thinking when a request omits the
``thinking`` field, so their responses can start with a ``thinking`` block and
spend output tokens on reasoning. Each model accepts a different value to turn
up-front thinking off, and each value is a 400 on models that don't accept it:

  - Claude Haiku 5.5:  ``{"type": "disabled"}``      (``between_tools`` => 400)
  - Claude Sonnet 5.5: ``{"type": "between_tools"}`` (``disabled`` => 400)

The value is therefore chosen per model. Models absent from the registry
(including Claude Sonnet 4.6, which does not think unless asked) get no
``thinking`` field, so their request bytes are unchanged.

Source: https://docs.aws.amazon.com/bedrock/latest/userguide/claude-messages-adaptive-thinking.html
"""
from __future__ import annotations

from typing import Any, Optional

from .cache_policy import normalize_model_key

# Keyed by NORMALIZED model id (region prefix stripped, lower-cased).
_THINKING_OFF_REGISTRY: dict[str, str] = {
    "anthropic.claude-haiku-5-5": "disabled",
    "anthropic.claude-sonnet-5-5": "between_tools",
}


def thinking_off_for(model_id: str) -> Optional[dict[str, str]]:
    """The ``thinking`` value that turns thinking off for ``model_id``.

    Returns ``None`` when the model needs no ``thinking`` field.
    """
    thinking_type = _THINKING_OFF_REGISTRY.get(normalize_model_key(model_id))
    return {"type": thinking_type} if thinking_type else None


def apply_thinking_off(body: dict[str, Any], model_id: str) -> dict[str, Any]:
    """Add the per-model ``thinking`` field to ``body`` in place and return it.

    Leaves ``body`` untouched for models without a registry entry.
    """
    thinking = thinking_off_for(model_id)
    if thinking is not None:
        body["thinking"] = thinking
    return body


def extract_reply_text(response: Any) -> Optional[str]:
    """Text of the first ``text`` content block in a decoded Anthropic response.

    Skips ``thinking`` / ``redacted_thinking`` blocks, which a Claude 5+ model can
    emit before its answer. Returns ``None`` when there is no text block.
    """
    if not isinstance(response, dict):
        return None
    content = response.get("content")
    if not isinstance(content, list):
        return None
    for block in content:
        if (
            isinstance(block, dict)
            and block.get("type") == "text"
            and isinstance(block.get("text"), str)
        ):
            return block["text"]
    return None
