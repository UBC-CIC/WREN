/**
 * Per-model `thinking` request field and reply-text extraction for Anthropic
 * models invoked through Bedrock InvokeModel.
 *
 * Claude 5 and later models run adaptive thinking when a request omits the
 * `thinking` field, so their responses can start with a `thinking` block and
 * spend output tokens on reasoning. Each model accepts a different value to turn
 * up-front thinking off, and each value is a 400 on models that don't accept it:
 *
 *   - Claude Haiku 5.5:  `{ type: 'disabled' }`      (`between_tools` => 400)
 *   - Claude Sonnet 5.5: `{ type: 'between_tools' }` (`disabled` => 400)
 *
 * The value is therefore chosen per model. Models absent from the registry
 * (including Claude Sonnet 4.6, which does not think unless asked) get no
 * `thinking` field, so their request bytes are unchanged.
 *
 * Source: https://docs.aws.amazon.com/bedrock/latest/userguide/claude-messages-adaptive-thinking.html
 *
 * Python mirror: `backend/engine/python/wren_engine/bedrock_thinking.py`.
 */
import { normalizeModelKey } from './cachePolicy.js';

/** A `thinking` value that turns off up-front thinking on a specific model. */
export type ThinkingOff = { readonly type: 'disabled' } | { readonly type: 'between_tools' };

/** Keyed by NORMALIZED model id (region prefix stripped, lower-cased). */
const THINKING_OFF_REGISTRY: Readonly<Record<string, ThinkingOff>> = {
  'anthropic.claude-haiku-5-5': { type: 'disabled' },
  'anthropic.claude-sonnet-5-5': { type: 'between_tools' },
};

/**
 * The `thinking` value that turns thinking off for `modelId`, or undefined when
 * the model needs no `thinking` field.
 */
export function thinkingOffFor(modelId: string): ThinkingOff | undefined {
  return THINKING_OFF_REGISTRY[normalizeModelKey(modelId)];
}

/**
 * Request-body fragment to spread into an Anthropic InvokeModel body:
 * `{ thinking }` for registered models, `{}` otherwise.
 */
export function thinkingFieldFor(modelId: string): { thinking?: ThinkingOff } {
  const thinking = thinkingOffFor(modelId);
  return thinking ? { thinking } : {};
}

/**
 * Text of the first `text` content block in a decoded Anthropic response, or
 * undefined when there is none. Skips `thinking` / `redacted_thinking` blocks,
 * which a Claude 5+ model can emit before its answer.
 */
export function extractReplyText(response: unknown): string | undefined {
  if (!response || typeof response !== 'object') return undefined;
  const content = (response as { content?: unknown }).content;
  if (!Array.isArray(content)) return undefined;
  for (const block of content) {
    if (
      block &&
      typeof block === 'object' &&
      (block as { type?: unknown }).type === 'text' &&
      typeof (block as { text?: unknown }).text === 'string'
    ) {
      return (block as { text: string }).text;
    }
  }
  return undefined;
}
