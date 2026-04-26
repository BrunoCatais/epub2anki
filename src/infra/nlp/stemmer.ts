// infra/nlp/stemmer.ts — Stem-based word form grouping

import natural from 'natural';
import type { Stemmer } from 'natural';

const {
  PorterStemmer,
  PorterStemmerFr,
  PorterStemmerDe,
  PorterStemmerEs,
  PorterStemmerIt,
  PorterStemmerPt,
  PorterStemmerRu,
  PorterStemmerNl,
  PorterStemmerNo,
  PorterStemmerSv,
  PorterStemmerUk,
} = natural;
import type { StemGroup } from '../../domain/types.js';
import { findContextSentences } from './sentences.js';

const MIN_FORMS = 2;
const MIN_FREQUENCY = 2;
const MAX_CONTEXT_SENTENCES = 3;

/**
 * Map of ISO 639-1 language codes to `natural` stemmer instances.
 * Falls back to {@link PorterStemmer} (English) for unsupported languages.
 */
const stemmerMap: Record<string, Stemmer> = {
  en: PorterStemmer,
  fr: PorterStemmerFr,
  de: PorterStemmerDe,
  es: PorterStemmerEs,
  it: PorterStemmerIt,
  pt: PorterStemmerPt,
  ru: PorterStemmerRu,
  nl: PorterStemmerNl,
  no: PorterStemmerNo,
  sv: PorterStemmerSv,
  uk: PorterStemmerUk,
};

/**
 * Detect groups of word forms sharing a common stem.
 *
 * For each token the stem is computed using the appropriate language stemmer.
 * Tokens are grouped by stem; groups with only one form or very low frequency
 * are discarded. Each group includes context sentences containing any of its
 * forms.
 *
 * @param tokens    - Array of lowercased tokens (may contain duplicates)
 * @param sentences - Pool of sentences for context extraction
 * @param lang      - ISO 639-1 language code
 * @returns Array of stem groups sorted by frequency descending
 */
export function detectStemGroups(
  tokens: string[],
  sentences: string[],
  lang: string,
): StemGroup[] {
  const stemmer = stemmerMap[lang] ?? PorterStemmer;

  // Group tokens by stem
  // stem → { forms: Set<string>, frequency: number }
  const groups = new Map<string, { forms: Set<string>; frequency: number }>();

  for (const token of tokens) {
    const stem = stemmer.stem(token);

    let group = groups.get(stem);
    if (!group) {
      group = { forms: new Set(), frequency: 0 };
      groups.set(stem, group);
    }

    group.forms.add(token);
    group.frequency += 1;
  }

  // Build StemGroup[] — filter out uninteresting groups
  const result: StemGroup[] = [];

  for (const [stem, { forms, frequency }] of groups) {
    if (forms.size < MIN_FORMS) continue;
    if (frequency < MIN_FREQUENCY) continue;

    // Find context sentences containing any form in the group
    const formsArr = [...forms];
    const contextSentences: string[] = [];

    for (const form of formsArr) {
      if (contextSentences.length >= MAX_CONTEXT_SENTENCES) break;
      const remaining = MAX_CONTEXT_SENTENCES - contextSentences.length;
      const found = findContextSentences(sentences, form, remaining);
      // Avoid duplicate sentences
      for (const s of found) {
        if (
          contextSentences.length < MAX_CONTEXT_SENTENCES &&
          !contextSentences.includes(s)
        ) {
          contextSentences.push(s);
        }
      }
    }

    result.push({
      stem,
      forms: formsArr,
      frequency,
      contextSentences,
    });
  }

  // Sort by frequency descending
  result.sort((a, b) => b.frequency - a.frequency);

  return result;
}
