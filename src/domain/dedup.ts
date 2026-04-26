// domain/dedup.ts — Repetition policy enforcement. Pure function.

import type { Card } from './types.js';

const MAX_CARDS_PER_ITEM = 3;

/**
 * Compute a simple edit distance (Levenshtein) between two strings.
 * Used to measure diversity of card fronts within a group.
 */
function editDistance(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;

  // Optimization: if one string is empty, distance = length of the other
  if (la === 0) return lb;
  if (lb === 0) return la;

  // Use two rows instead of full matrix for space efficiency
  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);

  for (let j = 0; j <= lb; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,       // deletion
        curr[j - 1] + 1,   // insertion
        prev[j - 1] + cost, // substitution
      );
    }
    // Swap rows
    [prev, curr] = [curr, prev];
  }

  return prev[lb];
}

/**
 * Select up to `limit` cards from a group, maximizing diversity
 * of `front` sentences using a greedy furthest-first approach
 * based on edit distance.
 */
function selectMostDiverse(cards: Card[], limit: number): Card[] {
  if (cards.length <= limit) return cards;

  // Start with the first card
  const selected: Card[] = [cards[0]];
  const remaining = cards.slice(1);

  while (selected.length < limit && remaining.length > 0) {
    let bestIndex = 0;
    let bestMinDist = -1;

    // Find the remaining card whose minimum distance to any
    // already-selected card is maximized (furthest-first)
    for (let i = 0; i < remaining.length; i++) {
      let minDist = Infinity;
      for (const sel of selected) {
        const d = editDistance(remaining[i].front, sel.front);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestIndex = i;
      }
    }

    selected.push(remaining[bestIndex]);
    remaining.splice(bestIndex, 1);
  }

  return selected;
}

/**
 * Enforces the repetition policy: at most 3 cards per sourceItem.
 *
 * - Groups cards by `sourceItem` (case-insensitive)
 * - For groups exceeding the limit, keeps the most diverse `front` sentences
 *   (maximized pairwise edit distance via greedy furthest-first selection)
 * - Returns the filtered array maintaining original order
 */
export function enforceRepetitionPolicy(cards: Card[]): Card[] {
  // Group cards by sourceItem (case-insensitive)
  const groups = new Map<string, Card[]>();

  for (const card of cards) {
    const key = card.sourceItem.toLowerCase();
    const group = groups.get(key);
    if (group) {
      group.push(card);
    } else {
      groups.set(key, [card]);
    }
  }

  // For each group, determine which cards to keep
  const keepSet = new Set<Card>();

  for (const group of groups.values()) {
    const kept = selectMostDiverse(group, MAX_CARDS_PER_ITEM);
    for (const card of kept) {
      keepSet.add(card);
    }
  }

  // Return cards in original order, filtering to only kept ones
  return cards.filter((card) => keepSet.has(card));
}

/** Similarity threshold above which two card fronts are considered near-duplicates. */
const NEAR_DUPLICATE_THRESHOLD = 0.80;

/**
 * Computes the normalized similarity (0–1) between two strings based on
 * Levenshtein edit distance: `1 - (distance / maxLength)`.
 */
function similarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - editDistance(a, b) / maxLen;
}

/**
 * Removes exact and near-duplicate cards based on front-text similarity.
 *
 * Cards are compared pairwise; when two fronts exceed
 * {@link NEAR_DUPLICATE_THRESHOLD} similarity, the **longer** card is dropped
 * (shorter = simpler = better for flashcards). Original order is preserved.
 *
 * This handles cross-batch duplicates that the LLM cannot detect because
 * batches are processed independently.
 *
 * @returns A new array with duplicates removed and the count of removed cards.
 */
export function deduplicateCards(cards: Card[]): { cards: Card[]; removed: number } {
  const dominated = new Set<number>();

  for (let i = 0; i < cards.length; i++) {
    if (dominated.has(i)) continue;
    for (let j = i + 1; j < cards.length; j++) {
      if (dominated.has(j)) continue;
      const sim = similarity(cards[i].front, cards[j].front);
      if (sim >= NEAR_DUPLICATE_THRESHOLD) {
        // Drop the longer card (keep simpler one)
        if (cards[i].front.length > cards[j].front.length) {
          dominated.add(i);
          break; // card i is out, move on
        } else {
          dominated.add(j);
        }
      }
    }
  }

  const kept = cards.filter((_, idx) => !dominated.has(idx));
  return { cards: kept, removed: cards.length - kept.length };
}
