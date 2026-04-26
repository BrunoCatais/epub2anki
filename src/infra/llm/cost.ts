// infra/llm/cost.ts — Token counting and cost estimation for Bedrock API

import type { LLMClient } from '../../domain/types.js';

/** Pricing tier: USD per 1 million tokens. */
interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
}

/** Pricing map for known Bedrock models. */
const MODEL_PRICING: Record<string, ModelPricing> = {
  'us.anthropic.claude-3-5-haiku-20241022-v1:0': {
    inputPerMillion: 0.80,
    outputPerMillion: 4.00,
  },
  'anthropic.claude-3-5-haiku-20241022-v1:0': {
    inputPerMillion: 0.80,
    outputPerMillion: 4.00,
  },
  'us.anthropic.claude-3-5-sonnet-20241022-v2:0': {
    inputPerMillion: 3.00,
    outputPerMillion: 15.00,
  },
  'amazon.nova-lite-v1:0': {
    inputPerMillion: 0.06,
    outputPerMillion: 0.24,
  },
  'amazon.nova-micro-v1:0': {
    inputPerMillion: 0.035,
    outputPerMillion: 0.14,
  },
};

const DEFAULT_MODEL = 'amazon.nova-micro-v1:0';

/**
 * Returns the pricing for the given model name.
 * Falls back to `amazon.nova-micro-v1:0` pricing for unknown models.
 */
export function getPricingForModel(modelName?: string): ModelPricing {
  const resolved = modelName ?? process.env.BEDROCK_MODEL_ID ?? DEFAULT_MODEL;
  return MODEL_PRICING[resolved] ?? MODEL_PRICING[DEFAULT_MODEL];
}

/**
 * Counts the number of tokens in a prompt using the LLM client's tokenizer.
 * Uses a character-based heuristic for Bedrock (~4 chars/token).
 */
export async function countPromptTokens(
  client: LLMClient,
  prompt: string,
): Promise<number> {
  return client.countTokens(prompt);
}

/**
 * Calculates the estimated USD cost for a given number of input and output tokens.
 * Resolves pricing from the model name (env or explicit), falls back to Nova Micro.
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
