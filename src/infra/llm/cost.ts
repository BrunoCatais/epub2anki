// infra/llm/cost.ts — Token counting and cost estimation for Bedrock API

import type { LLMClient } from '../../domain/types.js';

/** Pricing tier: USD per 1 million tokens. */
interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
}

/** Pricing map for known Bedrock models (Prices per 1M tokens). */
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
  'amazon.nova-2-lite-v1:0': {
    inputPerMillion: 0.33,  // Updated from 0.30
    outputPerMillion: 2.75,  // Updated from 2.50
  },
  'anthropic.claude-haiku-4-5-20251001-v1:0': {
    inputPerMillion: 1.00,  // Updated from 0.80
    outputPerMillion: 5.00,  // Updated from 4.00
  },
  'meta.llama4-scout-17b-instruct-v1:0': {
    inputPerMillion: 0.17,  // Updated from 0.15
    outputPerMillion: 0.66,  // Updated from 0.15
  },
};

const DEFAULT_MODEL = 'amazon.nova-micro-v1:0';

/**
 * Strips inference profile region prefixes (e.g. `us.`, `global.`) from model IDs
 * so pricing/config lookups work with both raw model IDs and profile IDs.
 */
function stripRegionPrefix(modelId: string): string {
  return modelId.replace(/^(us|global|eu|ap)\./, '');
}

/**
 * Returns the pricing for the given model name.
 * Falls back to `amazon.nova-micro-v1:0` pricing for unknown models.
 */
export function getPricingForModel(modelName?: string): ModelPricing {
  const resolved = modelName ?? process.env.BEDROCK_MODEL_ID ?? DEFAULT_MODEL;
  return MODEL_PRICING[resolved] ?? MODEL_PRICING[stripRegionPrefix(resolved)] ?? MODEL_PRICING[DEFAULT_MODEL];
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
