"""Per-model request fields and reply-text extraction for Anthropic models.

Python mirror of ``backend/feedback/src/bedrockThinking.ts``.

Claude 5 and later models differ from Claude Sonnet 4.6 in two ways that break
an unchanged request body:

1. They run adaptive thinking when a request omits the ``thinking`` field, so
   responses can start with a ``thinking`` block and spend output tokens on
   reasoning. Each model accepts a different value to turn up-front thinking
   off, and each value is a 400 on models that don't accept it:
     - Claude Haiku 5.5:  ``{"type": "disabled"}``      (``between_tools`` => 400)
     - Claude Sonnet 5.5: ``{"type": "between_tools"}`` (``disabled`` => 400)
2. They reject ``temperature`` with a 400 ("`temperature` is deprecated for
   this model"), verified against Bedrock in ca-central-1.

Models absent from the registry (including Claude Sonnet 4.6) keep
``temperature`` and get no ``thinking`` field, so their request bytes are
unchanged.

Source: https://docs.aws.amazon.com/bedrock/latest/userguide/claude-messages-adaptive-thinking.html
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Optional

from .cache_policy import normalize_model_key


@dataclass(frozen=True)
class _ModelRequestRules:
    thinking_off_type: str
    accepts_temperature: bool


# Keyed by NORMALIZED model id (region prefix stripped, lower-cased).
_MODEL_REQUEST_REGISTRY: dict[str, _ModelRequestRules] = {
    "anthropic.claude-haiku-5-5": _ModelRequestRules("disabled", accepts_temperature=False),
    "anthropic.claude-sonnet-5-5": _ModelRequestRules("between_tools", accepts_temperature=False),
}


def thinking_off_for(model_id: str) -> Optional[dict[str, str]]:
    """The ``thinking`` value that turns thinking off for ``model_id``.

    Returns ``None`` when the model needs no ``thinking`` field.
    """
    rules = _MODEL_REQUEST_REGISTRY.get(normalize_model_key(model_id))
    return {"type": rules.thinking_off_type} if rules else None


def accepts_temperature(model_id: str) -> bool:
    """Whether ``model_id`` accepts the ``temperature`` field (True if unknown)."""
    rules = _MODEL_REQUEST_REGISTRY.get(normalize_model_key(model_id))
    return rules.accepts_temperature if rules else True


def apply_model_request_rules(body: dict[str, Any], model_id: str) -> dict[str, Any]:
    """Adapt an Anthropic request ``body`` to ``model_id`` in place and return it.

    Drops ``temperature`` for models that reject it and adds the per-model
    ``thinking`` field. Leaves ``body`` untouched for unregistered models.
    """
    if not accepts_temperature(model_id):
        body.pop("temperature", None)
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
