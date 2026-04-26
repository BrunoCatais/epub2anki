import type { ProcessingState, BatchResult } from '../../domain/types.js';

export function reconcileRetries(
  state: ProcessingState,
  results: BatchResult[],
): ProcessingState {
  for (const result of results) {
    const batch = state.batches.find((b) => b.batchId === result.batchId);
    if (!batch) {
      continue;
    }

    const now = new Date().toISOString();

    if (result.status === 'done') {
      batch.status = 'done';
      batch.cards = result.cards;
      batch.errorMessage = undefined;
      batch.lastAttemptAt = now;
    } else {
      batch.status = 'error';
      batch.errorMessage = result.errorMessage;
      batch.lastAttemptAt = now;
    }
  }

  // Recalculate summary
  const batches = state.batches;
  state.summary = {
    totalBatches: batches.length,
    doneBatches: batches.filter((b) => b.status === 'done').length,
    errorBatches: batches.filter((b) => b.status === 'error').length,
    pendingBatches: batches.filter((b) => b.status === 'pending').length,
    totalCards: batches
      .filter((b) => b.status === 'done')
      .reduce((sum, b) => sum + b.cards.length, 0),
  };

  state.updatedAt = new Date().toISOString();

  return state;
}
