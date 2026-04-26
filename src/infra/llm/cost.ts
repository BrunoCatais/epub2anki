// infra/llm/cost.ts — Token counting and cost estimation for Gemini API

import type { LLMClient } from '../../domain/types.js';

/** Pricing tier: USD per 1 million tokens. */
interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
}

/** Pricing map for known Gemini models (paid tier, text-only). */
const MODEL_PRICING: Record<string, ModelPricing> = {
  'gemini-2.0-flash':      { inputPerMillion: 0.10,  outputPerMillion: 0.40 },
  'gemini-2.0-flash-lite': { inputPerMillion: 0.075, outputPerMillion: 0.30 },
  'gemini-2.5-flash':      { inputPerMillion: 0.15,  outputPerMillion: 0.60 },
  'gemini-2.5-pro':        { inputPerMillion: 1.25,  outputPerMillion: 10.00 },
};

const DEFAULT_MODEL = 'gemini-2.0-flash';

/**
 * Returns the pricing for the given model name.
 * Falls back to `gemini-2.0-flash` pricing for unknown models.
 */
export function getPricingForModel(modelName?: string): ModelPricing {
  const resolved = modelName ?? process.env.GEMINI_MODEL ?? DEFAULT_MODEL;
  return MODEL_PRICING[resolved] ?? MODEL_PRICING[DEFAULT_MODEL];
}

/**
 * Counts the number of tokens in a prompt using the LLM client's tokenizer.
 * This is a free operation — no generation cost.
 */
export async function countPromptTokens(
  client: LLMClient,
  prompt: string,
): Promise<number> {
  return client.countTokens(prompt);
}

/**
 * Calculates the estimated USD cost for a given number of input and output tokens.
 * Resolves pricing from the model name (env or explicit), falls back to Flash.
 */
export function calculateCost(
  inputTokens: number,
  outputTokens: number,
  modelName?: string,
): number {
  const pricing = getPricingForModel(modelName);
  const inputCost = (inputTokens / 1_000_000) * pricing.inputPerMillion;
  const outputCost = (outputTokens / 1_000_000) * pricing.outputPerMillion;
  return inputCost + outputCost;
}
