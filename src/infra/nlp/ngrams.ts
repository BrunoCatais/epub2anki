// infra/nlp/ngrams.ts — Expression detection via n-grams + PMI scoring

import natural from 'natural';

const { NGrams } = natural;
import type { FrequencyMap, Expression } from '../../domain/types.js';
import { filterStopwords } from './stopwords.js';

const PMI_THRESHOLD = 2.0;
const MIN_FREQUENCY = 2;

/**
 * Detect multi-word expressions in {@link text} using bigrams and trigrams
 * scored by Pointwise Mutual Information (PMI).
 *
 * PMI formula:
 * ```
 * PMI(x, y) = log2( P(x,y) / (P(x) * P(y)) )
 * ```
 *
 * N-grams are filtered by:
 * - PMI above {@link PMI_THRESHOLD}
 * - Frequency ≥ {@link MIN_FREQUENCY}
 * - Not starting or ending with a stopword
 *
 * Results are sorted by PMI descending.
 *
 * @param text     - Raw input text
 * @param freqMap  - Pre-computed frequency map for unigrams
 * @param lang     - ISO 639-1 language code
 * @returns Array of detected expressions with PMI scores
 */
export function detectExpressions(
  text: string,
  freqMap: FrequencyMap,
  lang: string,
  properNouns?: Set<string>,
): Expression[] {
  const totalTokens = freqMap.ranked.reduce((sum, e) => sum + e.count, 0);

  if (totalTokens === 0) {
    return [];
  }

  const expressions: Expression[] = [];

  // Process bigrams and trigrams
  for (const n of [2, 3] as const) {
    const ngrams: string[][] = NGrams.ngrams(text, n);
    const ngramCounts = countNgrams(ngrams);
    const totalNgrams = ngrams.length;

    if (totalNgrams === 0) continue;

    for (const [ngramKey, count] of ngramCounts.entries()) {
      if (count < MIN_FREQUENCY) continue;

      const tokens = ngramKey.split('\0');

      // Skip n-grams that start or end with a stopword
      const firstFiltered = filterStopwords([tokens[0]], lang);
      const lastFiltered = filterStopwords([tokens[tokens.length - 1]], lang);
      if (firstFiltered.length === 0 || lastFiltered.length === 0) continue;

      // Skip n-grams where ANY token is a proper noun
      if (properNouns && tokens.some((t) => properNouns.has(t.toLowerCase()))) continue;

      // Calculate PMI
      const pmi = computePMI(tokens, count, totalNgrams, freqMap, totalTokens);

      if (pmi < PMI_THRESHOLD) continue;

      expressions.push({
        text: tokens.join(' '),
        tokens,
        frequency: count,
        pmi,
      });
    }
  }

  // Sort by PMI descending
  expressions.sort((a, b) => b.pmi - a.pmi);

  return expressions;
}

/**
 * Count occurrences of each n-gram.
 * N-gram tokens are joined with a null character as separator to avoid
 * collisions with tokens that contain spaces.
 */
function countNgrams(ngrams: string[][]): Map<string, number> {
  const counts = new Map<string, number>();

  for (const gram of ngrams) {
    const key = gram.map((t) => t.toLowerCase()).join('\0');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return counts;
}

/**
 * Compute Pointwise Mutual Information for an n-gram.
 *
 * For a bigram (x, y):
 *   PMI = log2( P(x,y) / (P(x) * P(y)) )
 *
 * For a trigram (x, y, z):
 *   PMI = log2( P(x,y,z) / (P(x) * P(y) * P(z)) )
 */
function computePMI(
  tokens: string[],
  ngramCount: number,
  totalNgrams: number,
  freqMap: FrequencyMap,
  totalTokens: number,
): number {
  const pNgram = ngramCount / totalNgrams;

  let pIndividuals = 1;
  for (const token of tokens) {
    const tokenCount = freqMap.counts.get(token.toLowerCase()) ?? 0;
    if (tokenCount === 0) return 0;
    pIndividuals *= tokenCount / totalTokens;
  }

  if (pIndividuals === 0) return 0;

  return Math.log2(pNgram / pIndividuals);
}
