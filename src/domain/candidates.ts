// domain/candidates.ts — Candidate building and batching. Pure functions.

import type {
  AnalysisResult,
  GenerationConfig,
  Candidate,
  CandidateList,
  CandidateBatch,
} from './types.js';

const MAX_CONTEXT_SENTENCES = 3;
const DEFAULT_BATCH_SIZE = 40;

/** Regex for tokens that are purely numeric (including decimals, roman numerals). */
const NUMERIC_RE = /^[\d.,]+$/;

/** Regex for encoding artifacts and junk characters. */
const JUNK_RE = /[^\p{L}\p{N}\s'-]/u;

/**
 * Find up to `limit` sentences that contain the given term (case-insensitive).
 */
function findContextSentences(
  sentences: string[],
  term: string,
  limit: number,
): string[] {
  const lower = term.toLowerCase();
  const results: string[] = [];
  for (const s of sentences) {
    if (s.toLowerCase().includes(lower)) {
      results.push(s);
      if (results.length >= limit) break;
    }
  }
  return results;
}

/**
 * Build vocabulary candidates from filtered tokens and expressions.
 */
function buildVocabCandidates(
  analysis: AnalysisResult,
  properNouns: Set<string>,
): Candidate[] {
  const seen = new Set<string>();
  const candidates: Candidate[] = [];

  // Word candidates from filtered tokens (unique, ranked by frequency)
  for (const token of analysis.filteredTokens) {
    const lower = token.toLowerCase();
    if (seen.has(lower)) continue;
    // Skip proper nouns
    if (properNouns.has(lower)) continue;
    seen.add(lower);

    const freq = analysis.frequency.counts.get(token) ?? 1;
    const context = findContextSentences(
      analysis.sentences,
      token,
      MAX_CONTEXT_SENTENCES,
    );

    candidates.push({
      item: token,
      type: 'word',
      frequency: freq,
      contextSentences: context,
    });
  }

  // Expression candidates
  for (const expr of analysis.expressions) {
    const lower = expr.text.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);

    const context = findContextSentences(
      analysis.sentences,
      expr.text,
      MAX_CONTEXT_SENTENCES,
    );

    candidates.push({
      item: expr.text,
      type: 'expression',
      frequency: expr.frequency,
      contextSentences: context,
    });
  }

  return candidates;
}

/**
 * Build grammar candidates from stem groups.
 */
function buildGrammarCandidates(
  analysis: AnalysisResult,
  properNouns: Set<string>,
): Candidate[] {
  const seen = new Set<string>();
  const candidates: Candidate[] = [];

  for (const group of analysis.stemGroups) {
    // Skip stem groups where ANY form is a proper noun
    if (group.forms.some((f) => properNouns.has(f.toLowerCase()))) continue;

    // Use joined forms as the item (e.g. "run / runs / running")
    const item = group.forms.join(' / ');
    const lower = item.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);

    // Use context sentences from the stem group directly, limited
    const context = group.contextSentences.slice(0, MAX_CONTEXT_SENTENCES);

    candidates.push({
      item,
      type: 'grammar',
      frequency: group.frequency,
      contextSentences: context,
    });
  }

  return candidates;
}

/**
 * Score a candidate for sorting. Balances frequency with variety by
 * applying a logarithmic scale so high-frequency items don't completely
 * dominate, then adding a positional variety bonus.
 */
function scoreCandidate(candidate: Candidate, index: number, total: number): number {
  // Log-scaled frequency ensures diminishing returns for very frequent items
  const freqScore = Math.log2(candidate.frequency + 1);

  // Variety bonus: spread selections across the frequency range.
  // Items in the middle of the list get a slight boost.
  const positionRatio = total > 1 ? index / (total - 1) : 0;
  const varietyBonus = Math.sin(positionRatio * Math.PI) * 2;

  // Context richness bonus: candidates with more context are more useful
  const contextBonus = candidate.contextSentences.length * 0.5;

  return freqScore + varietyBonus + contextBonus;
}

/**
 * Deduplicate candidates by item text (case-insensitive).
 */
function deduplicateCandidates(candidates: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  const result: Candidate[] = [];

  for (const c of candidates) {
    const key = c.item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(c);
  }

  return result;
}

/**
 * Filter out low-quality candidates that are unlikely to produce useful flashcards.
 *
 * Removes:
 * - Items shorter than 3 characters (articles, single-letter noise, tokenizer fragments)
 * - Purely numeric tokens (dates, page numbers, counts)
 * - Items with encoding artifacts or junk characters
 * - Items with no context sentences (LLM can't create meaningful cards)
 * - Hapax legomena (frequency = 1) in large books (50K+ tokens) — likely typos/OCR noise
 */
function filterLowQualityCandidates(
  candidates: Candidate[],
  tokenCount: number,
): Candidate[] {
  const isLargeBook = tokenCount >= 50_000;

  return candidates.filter((c) => {
    // Too short — articles, single letters, tokenizer fragments (e.g. "pi", "me", "et")
    if (c.item.length < 3) return false;

    // Purely numeric
    if (NUMERIC_RE.test(c.item)) return false;

    // Contains encoding artifacts or junk characters (but allow hyphens, apostrophes)
    // Skip junk check for grammar candidates — their items contain '/' separators by design
    if (c.type !== 'grammar' && JUNK_RE.test(c.item)) return false;

    // No context sentences — LLM can't demonstrate the word in use
    if (c.contextSentences.length === 0) return false;

    // Hapax legomena in large books — likely noise
    if (isLargeBook && c.frequency === 1 && c.type === 'word') return false;

    return true;
  });
}

/**
 * Sort candidates by a balanced score (not purely frequency).
 */
function sortByBalancedScore(candidates: Candidate[]): Candidate[] {
  // First sort by frequency descending to establish position
  const sorted = [...candidates].sort((a, b) => b.frequency - a.frequency);

  // Score each candidate with position-aware variety
  const scored = sorted.map((c, i) => ({
    candidate: c,
    score: scoreCandidate(c, i, sorted.length),
  }));

  // Re-sort by composite score
  scored.sort((a, b) => b.score - a.score);

  return scored.map((s) => s.candidate);
}

/**
 * Compute the candidate limit based on book size or user override.
 *
 * - If `maxCards` is provided, work backwards: `candidates = max_cards / 2.5`
 *   (LLM generates ~2-3 cards per candidate), minimum 20.
 * - Otherwise, scale with content: `total_tokens / 200`, minimum 100, no upper cap.
 */
export function computeCandidateLimit(tokenCount: number, maxCards?: number): number {
  if (maxCards !== undefined) {
    return Math.max(Math.round(maxCards / 2.5), 20);
  }
  return Math.max(Math.floor(tokenCount / 200), 100);
}

/**
 * Builds a structured candidate list from analysis results and generation config.
 *
 * Based on `config.focus`:
 * - `vocabulary`: vocab candidates only (words + expressions), limited to N
 * - `grammar`: grammar candidates only (stem groups), limited to N
 * - `both`: independent full pools — vocab gets N candidates, grammar gets N candidates
 *
 * Deduplicates, scores for frequency + variety, and limits total count.
 */
export function buildCandidates(
  analysis: AnalysisResult,
  config: GenerationConfig,
  tokenCount: number,
): CandidateList {
  const limit = computeCandidateLimit(tokenCount, config.maxCards);

  let vocab: Candidate[] = [];
  let grammar: Candidate[] = [];

  const properNouns = analysis.properNouns;

  if (config.focus === 'vocabulary' || config.focus === 'both') {
    vocab = buildVocabCandidates(analysis, properNouns);
    vocab = filterLowQualityCandidates(vocab, tokenCount);
    vocab = deduplicateCandidates(vocab);
    vocab = sortByBalancedScore(vocab);
  }

  if (config.focus === 'grammar' || config.focus === 'both') {
    grammar = buildGrammarCandidates(analysis, properNouns);
    grammar = filterLowQualityCandidates(grammar, tokenCount);
    grammar = deduplicateCandidates(grammar);
    grammar = sortByBalancedScore(grammar);
  }

  // Apply limits — in `both` mode each pool gets the full limit independently
  if (config.focus === 'vocabulary') {
    vocab = vocab.slice(0, limit);
  } else if (config.focus === 'grammar') {
    grammar = grammar.slice(0, limit);
  } else {
    vocab = vocab.slice(0, limit);
    grammar = grammar.slice(0, limit);
  }

  return {
    vocab,
    grammar,
    totalCandidates: vocab.length + grammar.length,
  };
}

/**
 * Formats a batch ID with zero-padded index: `batch-001`, `batch-002`, etc.
 */
function formatBatchId(index: number): string {
  return `batch-${String(index + 1).padStart(3, '0')}`;
}

/**
 * Splits a candidate list into batches of a given max size.
 *
 * - Default max ~25 candidates per batch
 * - Each batch gets a deterministic `batchId` (`batch-001`, `batch-002`, ...)
 * - For `both` mode, mixes vocab and grammar candidates within each batch
 */
export function splitIntoBatches(
  candidates: CandidateList,
  maxCandidatesPerBatch: number = DEFAULT_BATCH_SIZE,
): CandidateBatch[] {
  // Interleave vocab and grammar candidates for mixed batches
  const interleaved = interleaveCandidates(candidates.vocab, candidates.grammar);

  if (interleaved.length === 0) {
    return [];
  }

  const batches: CandidateBatch[] = [];

  for (let i = 0; i < interleaved.length; i += maxCandidatesPerBatch) {
    const chunk = interleaved.slice(i, i + maxCandidatesPerBatch);
    batches.push({
      batchId: formatBatchId(batches.length),
      candidates: chunk,
    });
  }

  return batches;
}

/**
 * Interleave two candidate arrays so that vocab and grammar items
 * are mixed within each batch. Uses a ratio-based approach: for every
 * N vocab items, insert proportional grammar items.
 */
function interleaveCandidates(
  vocab: Candidate[],
  grammar: Candidate[],
): Candidate[] {
  if (vocab.length === 0) return [...grammar];
  if (grammar.length === 0) return [...vocab];

  const result: Candidate[] = [];
  const total = vocab.length + grammar.length;
  let vi = 0;
  let gi = 0;

  for (let i = 0; i < total; i++) {
    // Determine whether to pick vocab or grammar based on remaining ratios
    const vocabRemaining = vocab.length - vi;
    const grammarRemaining = grammar.length - gi;
    const totalRemaining = vocabRemaining + grammarRemaining;

    if (totalRemaining === 0) break;

    // Pick vocab if its share of remaining is >= grammar's share, or grammar exhausted
    if (gi >= grammar.length) {
      result.push(vocab[vi++]);
    } else if (vi >= vocab.length) {
      result.push(grammar[gi++]);
    } else if (vocabRemaining / totalRemaining >= grammarRemaining / totalRemaining) {
      result.push(vocab[vi++]);
    } else {
      result.push(grammar[gi++]);
    }
  }

  return result;
}
