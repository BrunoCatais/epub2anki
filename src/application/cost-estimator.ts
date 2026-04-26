// application/cost-estimator.ts — Cost estimation for LLM batch processing

import type {
  CandidateBatch,
  GenerationConfig,
  CostEstimate,
  LLMClient,
} from '../domain/types.js';
import { buildCardPrompt } from '../infra/llm/prompts.js';
import { countPromptTokens, calculateCost } from '../infra/llm/cost.js';

/**
 * Estimates the USD cost for processing a set of candidate batches through
 * the LLM (AWS Bedrock).
 *
 * For each batch:
 * 1. Builds the full prompt via `buildCardPrompt()`
 * 2. Counts input tokens via the LLM client's tokenizer (free operation)
 * 3. Estimates output tokens as ~15% of input (empirically measured)
 * 4. Calculates cost using Bedrock model pricing
 *
 * @param batches           - Array of candidate batches to estimate
 * @param config            - Generation config (languages, focus mode)
 * @param client            - LLM client for token counting
 * @param skippedBatchCount - Number of batches already completed (for display)
 * @returns Cost estimate with token counts and USD amount
 */
export async function estimateCost(
  batches: CandidateBatch[],
  config: GenerationConfig,
  client: LLMClient,
  skippedBatchCount: number = 0,
): Promise<CostEstimate> {
  let totalInputTokens = 0;

  for (const batch of batches) {
    const prompt = buildCardPrompt(batch, config);
    const tokens = await countPromptTokens(client, prompt);
    totalInputTokens += tokens;
  }

  // Estimated output tokens as ~15% of input (empirically measured: 8-20% across sample batches)
  const totalOutputTokens = Math.round(totalInputTokens * 0.15);

  // Calculate USD cost
  const estimatedCostUSD = calculateCost(totalInputTokens, totalOutputTokens);

  return {
    totalInputTokens,
    totalOutputTokens,
    estimatedCostUSD,
    batchCount: batches.length,
    skippedBatchCount,
  };
}
