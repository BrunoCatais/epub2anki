// application/generate.ts — Full generation use case with state management

import type {
  GenerationConfig,
  CandidateBatch,
  BatchResult,
  Card,
} from '../domain/types.js';
import { splitIntoBatches } from '../domain/candidates.js';
import { enforceRepetitionPolicy, deduplicateCards } from '../domain/dedup.js';
import { parseEpub } from '../infra/epub/parser.js';
import { createLLMClient } from '../infra/llm/client.js';
import { buildCardPrompt, parseCardResponse } from '../infra/llm/prompts.js';
import { createStateManager, computeFileHash } from '../infra/state/manager.js';
import { reconcileRetries } from '../infra/state/reconciler.js';
import { writeCSV, getDefaultOutputPath } from '../infra/output/csv.js';
import { analyzeBook } from './analyze.js';
import { estimateCost } from './cost-estimator.js';

/** Delay between batch LLM calls for rate limiting (ms). */
const BATCH_DELAY_MS = 2000;

/**
 * Runs the full generation pipeline:
 *
 * 1. Parse epub
 * 2. Analyze book (local NLP)
 * 3. Split into batches
 * 4. Compute file hash for state tracking
 * 5. State management (resume / initialize)
 * 6. Handle --retry-errors mode
 * 7. Cost estimation
 * 8. Process batches through LLM with checkpointing
 * 9. Dedup and write CSV output
 *
 * Supports graceful SIGINT handling — progress is saved after every batch.
 */
export async function runGenerate(config: GenerationConfig): Promise<void> {
  // --- SIGINT handling ---
  let interrupted = false;
  const onSigint = (): void => {
    interrupted = true;
    console.log('\nInterrupted. Progress saved — run the same command to resume.');
  };
  process.on('SIGINT', onSigint);

  try {
    await runGenerateInner(config, () => interrupted);
  } finally {
    process.off('SIGINT', onSigint);
  }
}

/**
 * Inner implementation extracted so SIGINT handler setup/teardown
 * is cleanly separated in the outer function.
 */
async function runGenerateInner(
  config: GenerationConfig,
  isInterrupted: () => boolean,
): Promise<void> {
  // 1. Parse epub
  const content = await parseEpub(config.inputFile);

  // 2. Analyze book
  const candidates = analyzeBook(content, config);

  // 3. Split into batches
  const batches = splitIntoBatches(candidates);

  if (batches.length === 0) {
    console.log('No candidates found — nothing to generate.');
    return;
  }

  console.log(`[LOCAL] Split into ${batches.length} batches`);

  // 4. Compute file hash
  const fileHash = await computeFileHash(config.inputFile);

  // 5. State management
  const stateManager = createStateManager(config, fileHash, content.title);
  const existingState = await stateManager.load();

  if (existingState) {
    // Validate that hash and config match
    const configMatch =
      existingState.fileHash === fileHash &&
      existingState.config.bookLang === config.bookLang &&
      existingState.config.translationLang === config.translationLang &&
      existingState.config.focus === config.focus;

    if (!configMatch) {
      throw new Error(
        'State file exists but config/file mismatch. ' +
          'Delete the state file to start fresh: ' +
          stateManager.getStatePath(),
      );
    }

    const { summary } = existingState;
    console.log(
      `Resuming: ${summary.doneBatches}/${summary.totalBatches} batches done, ` +
        `${summary.errorBatches} errors, ${summary.pendingBatches} pending`,
    );
  } else {
    // Initialize new state
    const batchInfos = batches.map((b) => ({
      batchId: b.batchId,
      candidateCount: b.candidates.length,
    }));
    await stateManager.initialize(batchInfos);
  }

  // 6. Handle --retry-errors mode
  if (config.retryErrors) {
    await handleRetryErrors(config, batches, stateManager, isInterrupted);
    return;
  }

  // 7. Cost estimation on pending batches
  const pendingBatchStates = stateManager.getPendingBatches();
  const pendingBatchIds = new Set(pendingBatchStates.map((b) => b.batchId));
  const pendingBatches = batches.filter((b) => pendingBatchIds.has(b.batchId));

  if (pendingBatches.length === 0) {
    console.log('All batches already processed. Regenerating CSV...');
    await finalizeOutput(stateManager, config);
    return;
  }

  const skippedCount = batches.length - pendingBatches.length;
  const client = createLLMClient();
  const estimate = await estimateCost(pendingBatches, config, client, skippedCount);

  console.log(
    `\nEstimated cost for ${estimate.batchCount} batches:\n` +
      `  Input tokens: ~${estimate.totalInputTokens.toLocaleString()}\n` +
      `  Output tokens: ~${estimate.totalOutputTokens.toLocaleString()} (estimated)\n` +
      `  Estimated cost: ~$${estimate.estimatedCostUSD.toFixed(4)} USD`,
  );
  console.log('Proceeding...\n');

  // 8. Process batches
  const totalBatches = batches.length;
  let totalCards = stateManager.getAllCards().length;
  const startTime = Date.now();

  for (let i = 0; i < pendingBatches.length; i++) {
    if (isInterrupted()) break;

    const batch = pendingBatches[i];
    const globalIndex = batches.findIndex((b) => b.batchId === batch.batchId) + 1;
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(0);

    console.log(
      `[${globalIndex}/${totalBatches}] Processing batch (${totalCards} cards so far, ${elapsed}s elapsed)...`,
    );

    try {
      const prompt = buildCardPrompt(batch, config);
      const response = await client.generate(prompt);
      const cards = parseCardResponse(response);

      await stateManager.markBatchDone(batch.batchId, cards);
      totalCards += cards.length;

      if (cards.length === 0) {
        console.log('  → 0 cards (LLM discarded all candidates)');
      } else {
        console.log(`  → +${cards.length} cards`);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      await stateManager.markBatchError(batch.batchId, message);
      console.warn(`  ✗ Error: ${message}`);
    }

    // Rate limiting delay (skip after last batch or if interrupted)
    if (i < pendingBatches.length - 1 && !isInterrupted()) {
      await delay(BATCH_DELAY_MS);
    }
  }

  // 9. Finalize
  await finalizeOutput(stateManager, config);
}

/**
 * Handles the --retry-errors flow:
 * - Loads state, finds errored batches
 * - Re-processes them through the LLM
 * - Reconciles results into state
 * - Regenerates CSV
 */
async function handleRetryErrors(
  config: GenerationConfig,
  batches: CandidateBatch[],
  stateManager: import('../domain/types.js').StateManager,
  isInterrupted: () => boolean,
): Promise<void> {
  const erroredBatchStates = stateManager.getErroredBatches();

  if (erroredBatchStates.length === 0) {
    console.log('No errored batches to retry.');
    return;
  }

  console.log(`[LLM] Retrying ${erroredBatchStates.length} errored batches...`);

  const client = createLLMClient();
  const erroredBatchIds = new Set(erroredBatchStates.map((b) => b.batchId));
  const erroredBatches = batches.filter((b) => erroredBatchIds.has(b.batchId));
  const results: BatchResult[] = [];

  for (let i = 0; i < erroredBatches.length; i++) {
    if (isInterrupted()) break;

    const batch = erroredBatches[i];
    console.log(
      `[LLM] Retrying batch ${i + 1}/${erroredBatches.length} (${batch.batchId})...`,
    );

    try {
      const prompt = buildCardPrompt(batch, config);
      const response = await client.generate(prompt);
      const cards = parseCardResponse(response);

      results.push({
        batchId: batch.batchId,
        status: 'done',
        cards,
      });

      console.log(`  Done: ${cards.length} cards generated`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      results.push({
        batchId: batch.batchId,
        status: 'error',
        cards: [],
        errorMessage: message,
      });

      console.warn(`  Error: ${message} — still errored`);
    }

    // Rate limiting delay
    if (i < erroredBatches.length - 1 && !isInterrupted()) {
      await delay(BATCH_DELAY_MS);
    }
  }

  // Reconcile retry results into state
  const state = stateManager.getState();
  reconcileRetries(state, results);

  // Mark each result in the state manager to persist
  for (const result of results) {
    if (result.status === 'done') {
      await stateManager.markBatchDone(result.batchId, result.cards);
    } else {
      await stateManager.markBatchError(
        result.batchId,
        result.errorMessage ?? 'Unknown error',
      );
    }
  }

  // Regenerate output
  await finalizeOutput(stateManager, config);
}

/**
 * Finalizes the generation: deduplicates cards, writes CSV, logs summary.
 */
async function finalizeOutput(
  stateManager: import('../domain/types.js').StateManager,
  config: GenerationConfig,
): Promise<void> {
  const allCards = stateManager.getAllCards();
  const policyCards = enforceRepetitionPolicy(allCards);
  const { cards: dedupedCards, removed } = deduplicateCards(policyCards);
  if (removed > 0) {
    console.log(`[GENERATE] Removed ${removed} duplicate/near-duplicate cards`);
  }

  const outputPath = config.outputFile ?? getDefaultOutputPath(config.inputFile);
  await writeCSV(dedupedCards, outputPath);

  const state = stateManager.getState();
  const { summary } = state;

  console.log(
    `\nDone! ${dedupedCards.length} cards from ${summary.doneBatches}/${summary.totalBatches} batches.`,
  );

  if (summary.errorBatches > 0) {
    console.log(
      `  ${summary.errorBatches} batches had errors (use --retry-errors to recover)`,
    );
  }

  console.log(`  Output: ${outputPath}`);
  console.log(`  State: ${stateManager.getStatePath()}`);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
