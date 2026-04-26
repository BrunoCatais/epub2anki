// infra/nlp/sentences.ts — Sentence extraction and context pairing

import natural from 'natural';

const { SentenceTokenizer } = natural;

const MIN_SENTENCE_LENGTH = 10;

/** Common abbreviations that should not be treated as sentence boundaries. */
const ABBREVIATIONS = [
  'Mr', 'Mrs', 'Ms', 'Dr', 'Prof', 'Sr', 'Jr', 'St',
  'etc', 'vs', 'approx', 'dept', 'est', 'vol',
  'Fig', 'fig', 'Eq', 'eq', 'no', 'No',
];

/**
 * Extract sentences from a plain-text string using `natural`'s
 * {@link SentenceTokenizer}. Very short sentences (< 10 chars) are discarded.
 *
 * @param text - Raw input text
 * @returns Array of trimmed sentences
 */
export function extractSentences(text: string): string[] {
  const tokenizer = new SentenceTokenizer(ABBREVIATIONS);
  const raw = tokenizer.tokenize(text) ?? [];

  return raw
    .map((s) => s.trim())
    .filter((s) => s.length >= MIN_SENTENCE_LENGTH);
}

/**
 * Find sentences that contain a given item (word or expression).
 *
 * Matching is case-insensitive. For multi-word items a simple substring match
 * is used; for single words a word-boundary regex is applied.  Results are
 * sorted by sentence length ascending (shorter sentences are preferred for
 * flashcards) and limited to {@link maxCount}.
 *
 * @param sentences - Pool of sentences to search
 * @param item      - Word or expression to look for
 * @param maxCount  - Maximum number of matching sentences to return
 * @returns Array of matching sentences, sorted by length ascending
 */
export function findContextSentences(
  sentences: string[],
  item: string,
  maxCount: number,
): string[] {
  const lower = item.toLowerCase();
  const isMultiWord = item.includes(' ');

  const matches = sentences.filter((s) => {
    const sLower = s.toLowerCase();
    if (isMultiWord) {
      return sLower.includes(lower);
    }
    // Use word boundary regex for single words
    const re = new RegExp(`\\b${escapeRegex(lower)}\\b`, 'i');
    return re.test(s);
  });

  // Prefer shorter sentences — better for flashcards
  matches.sort((a, b) => a.length - b.length);

  return matches.slice(0, maxCount);
}

/** Escape special regex characters in a string. */
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
