/**
 * Per-model request fields and reply-text extraction for Anthropic models
 * invoked through Bedrock InvokeModel.
 *
 * Claude 5 and later models differ from Claude Sonnet 4.6 in two ways that
 * break an unchanged request body:
 *
 * 1. They run adaptive thinking when a request omits the `thinking` field, so
 *    responses can start with a `thinking` block and spend output tokens on
 *    reasoning. Each model accepts a different value to turn up-front thinking
 *    off, and each value is a 400 on models that don't accept it:
 *      - Claude Haiku 5.5:  `{ type: 'disabled' }`      (`between_tools` => 400)
 *      - Claude Sonnet 5.5: `{ type: 'between_tools' }` (`disabled` => 400)
 * 2. They reject `temperature` with a 400 ("`temperature` is deprecated for
 *    this model"), verified against Bedrock in ca-central-1.
 *
 * Models absent from the registry (including Claude Sonnet 4.6) keep
 * `temperature` and get no `thinking` field, so their request bytes are
 * unchanged.
 *
 * Source: https://docs.aws.amazon.com/bedrock/latest/userguide/claude-messages-adaptive-thinking.html
 *
 * Python mirror: `backend/engine/python/wren_engine/bedrock_thinking.py`.
 */
import { normalizeModelKey } from "./cachePolicy.js";

/** A `thinking` value that turns off up-front thinking on a specific model. */
export type ThinkingOff =
  | { readonly type: "disabled" }
  | { readonly type: "between_tools" };

interface ModelRequestRules {
  /** `thinking` value that turns up-front thinking off. */
  readonly thinkingOff: ThinkingOff;
  /** False when the model rejects the `temperature` field. */
  readonly acceptsTemperature: boolean;
}

/** Keyed by NORMALIZED model id (region prefix stripped, lower-cased). */
const MODEL_REQUEST_REGISTRY: Readonly<Record<string, ModelRequestRules>> = {
  "anthropic.claude-haiku-5-5": {
    thinkingOff: { type: "disabled" },
    acceptsTemperature: false,
  },
  "anthropic.claude-sonnet-5-5": {
    thinkingOff: { type: "between_tools" },
    acceptsTemperature: false,
  },
};

/**
 * The `thinking` value that turns thinking off for `modelId`, or undefined when
 * the model needs no `thinking` field.
 */
export function thinkingOffFor(modelId: string): ThinkingOff | undefined {
  return MODEL_REQUEST_REGISTRY[normalizeModelKey(modelId)]?.thinkingOff;
}

/** Whether `modelId` accepts the `temperature` field (true for unknown models). */
export function acceptsTemperature(modelId: string): boolean {
  return (
    MODEL_REQUEST_REGISTRY[normalizeModelKey(modelId)]?.acceptsTemperature ??
    true
  );
}

/**
 * Request-body fragment to spread into an Anthropic InvokeModel body in place of
 * a literal `temperature`: `{ temperature }` for models that accept it, plus
 * `{ thinking }` for models that need thinking turned off.
 */
export function modelRequestFields(
  modelId: string,
  options: { temperature: number },
): { temperature?: number; thinking?: ThinkingOff } {
  const fields: { temperature?: number; thinking?: ThinkingOff } = {};
  if (acceptsTemperature(modelId)) fields.temperature = options.temperature;
  const thinking = thinkingOffFor(modelId);
  if (thinking) fields.thinking = thinking;
  return fields;
}

/**
 * Text of the first `text` content block in a decoded Anthropic response, or
 * undefined when there is none. Skips `thinking` / `redacted_thinking` blocks,
 * which a Claude 5+ model can emit before its answer.
 */
export function extractReplyText(response: unknown): string | undefined {
  if (!response || typeof response !== "object") return undefined;
  const content = (response as { content?: unknown }).content;
  if (!Array.isArray(content)) return undefined;
  for (const block of content) {
    if (
      block &&
      typeof block === "object" &&
      (block as { type?: unknown }).type === "text" &&
      typeof (block as { text?: unknown }).text === "string"
    ) {
      return (block as { text: string }).text;
    }
  }
  return undefined;
}
