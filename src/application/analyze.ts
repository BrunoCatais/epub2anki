// application/analyze.ts — Local NLP analysis orchestrator

import type {
  BookContent,
  GenerationConfig,
  CandidateList,
  AnalysisResult,
} from '../domain/types.js';
import { countFrequency } from '../domain/frequency.js';
import { buildCandidates } from '../domain/candidates.js';
import { tokenize } from '../infra/nlp/tokenizer.js';
import { extractSentences } from '../infra/nlp/sentences.js';
import { filterStopwords } from '../infra/nlp/stopwords.js';
import { detectExpressions } from '../infra/nlp/ngrams.js';
import { detectStemGroups } from '../infra/nlp/stemmer.js';

/**
 * Detect proper nouns by checking which tokens appear predominantly
 * capitalized in the original text. Excludes sentence-start positions
 * (after `.`, `!`, `?`, or at text start) from the capitalization count
 * since those are always capitalized regardless.
 *
 * A token is considered a proper noun if >50% of its non-sentence-start
 * occurrences are capitalized, and it has at least 3 characters.
 */
function detectProperNouns(
  fullText: string,
  uniqueTokens: Iterable<string>,
): Set<string> {
  const properNouns = new Set<string>();

  // Pre-compute sentence-start positions: positions right after `.!?` + whitespace, or text start
  // We'll mark character offsets that are "sentence starts"
  const sentenceStartOffsets = new Set<number>();
  sentenceStartOffsets.add(0); // text start is always a sentence start

  // Find all positions after sentence-ending punctuation followed by whitespace
  const sentenceStartRe = /[.!?…]\s+/g;
  let m: RegExpExecArray | null;
  while ((m = sentenceStartRe.exec(fullText)) !== null) {
    // The next word starts at the end of this match
    sentenceStartOffsets.add(m.index + m[0].length);
  }

  for (const token of uniqueTokens) {
    // Skip short tokens — never consider them proper nouns
    if (token.length < 3) continue;

    // Escape special regex chars in the token
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // Find all occurrences (case-insensitive) of this token as a whole word
    const allRe = new RegExp(`\\b${escaped}\\b`, 'gi');
    let totalNonSentenceStart = 0;
    let capitalizedNonSentenceStart = 0;

    let match: RegExpExecArray | null;
    while ((match = allRe.exec(fullText)) !== null) {
      const offset = match.index;
      // Skip occurrences at sentence-start positions
      if (sentenceStartOffsets.has(offset)) continue;

      totalNonSentenceStart++;

      // Check if this occurrence is capitalized (first char is uppercase)
      const firstChar = fullText[offset];
      if (firstChar && firstChar === firstChar.toUpperCase() && firstChar !== firstChar.toLowerCase()) {
        capitalizedNonSentenceStart++;
      }
    }

    // Need at least 2 non-sentence-start occurrences to judge
    if (totalNonSentenceStart < 2) continue;

    // More than 50% capitalized → proper noun
    if (capitalizedNonSentenceStart / totalNonSentenceStart > 0.5) {
      properNouns.add(token.toLowerCase());
    }
  }

  return properNouns;
}

/**
 * Orchestrates all local NLP analysis steps on a book's content,
 * then builds a structured candidate list for LLM processing.
 *
 * Pipeline:
 * 1. Detect proper nouns from original text (before lowercasing)
 * 2. Tokenize all chapter text
 * 3. Extract sentences
 * 4. Count token frequency
 * 5. Filter stopwords
 * 6. Detect multi-word expressions (filtered by proper nouns)
 * 7. Detect stem groups for grammar candidates
 * 8. Build final candidate list via domain logic
 */
export function analyzeBook(
  content: BookContent,
  config: GenerationConfig,
): CandidateList {
  console.log(`[LOCAL] Analyzing book... ${content.chapters.length} chapters`);

  // Concatenate all chapter texts
  const fullText = content.chapters.map((ch) => ch.text).join('\n\n');

  // 1. Tokenize with target language
  const tokens = tokenize(fullText, config.targetLang);

  // 2. Extract sentences
  const sentences = extractSentences(fullText);

  // 3. Count frequency
  const frequency = countFrequency(tokens);

  // 4. Detect proper nouns BEFORE filtering (needs the full unique token set)
  const properNouns = detectProperNouns(fullText, frequency.counts.keys());
  console.log(
    `[LOCAL] Detected ${properNouns.size} proper nouns: ${[...properNouns].slice(0, 15).join(', ')}${properNouns.size > 15 ? '...' : ''}`,
  );

  // 5. Filter stopwords
  const filteredTokens = filterStopwords(tokens, config.targetLang);

  // 6. Detect multi-word expressions (proper nouns passed for filtering)
  const expressions = detectExpressions(fullText, frequency, config.targetLang, properNouns);

  // 7. Detect stem groups for grammar candidates
  const stemGroups = detectStemGroups(tokens, sentences, config.targetLang);

  const uniqueTokens = frequency.counts.size;
  console.log(
    `[LOCAL] Found ${uniqueTokens} unique tokens, ${expressions.length} expressions, ${stemGroups.length} stem groups`,
  );

  // Combine into AnalysisResult
  const analysis: AnalysisResult = {
    tokens,
    sentences,
    frequency,
    filteredTokens,
    expressions,
    stemGroups,
    tokenCount: tokens.length,
    properNouns,
  };

  // Build candidates via domain logic
  const candidates = buildCandidates(analysis, config, analysis.tokenCount);

  console.log(
    `[LOCAL] Built ${candidates.totalCandidates} candidates (${candidates.vocab.length} vocab, ${candidates.grammar.length} grammar)`,
  );

  return candidates;
}
