// domain/frequency.ts — Frequency counting and ranking. Pure function.

import type { FrequencyMap, FrequencyEntry } from './types.js';

/**
 * Counts occurrences of each token and returns a frequency map
 * with a descending-sorted ranking.
 *
 * Pure function — same input always produces the same output.
 */
export function countFrequency(tokens: string[]): FrequencyMap {
  const counts = new Map<string, number>();

  for (const token of tokens) {
    const current = counts.get(token) ?? 0;
    counts.set(token, current + 1);
  }

  const ranked: FrequencyEntry[] = Array.from(counts.entries())
    .map(([token, count]) => ({ token, count }))
    .sort((a, b) => {
      // Primary: descending count
      if (b.count !== a.count) return b.count - a.count;
      // Secondary: stable alphabetical for determinism
      return a.token.localeCompare(b.token);
    });

  return { counts, ranked };
}
