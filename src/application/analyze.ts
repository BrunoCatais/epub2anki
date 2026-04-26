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
 * Orchestrates all local NLP analysis steps on a book's content,
 * then builds a structured candidate list for LLM processing.
 *
 * Pipeline:
 * 1. Tokenize all chapter text
 * 2. Extract sentences
 * 3. Count token frequency
 * 4. Filter stopwords
 * 5. Detect multi-word expressions
 * 6. Detect stem groups for grammar candidates
 * 7. Build final candidate list via domain logic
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

  // 4. Filter stopwords
  const filteredTokens = filterStopwords(tokens, config.targetLang);

  // 5. Detect multi-word expressions
  const expressions = detectExpressions(fullText, frequency, config.targetLang);

  // 6. Detect stem groups for grammar candidates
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
  };

  // Build candidates via domain logic
  const candidates = buildCandidates(analysis, config, analysis.tokenCount);

  console.log(
    `[LOCAL] Built ${candidates.totalCandidates} candidates (${candidates.vocab.length} vocab, ${candidates.grammar.length} grammar)`,
  );

  return candidates;
}
