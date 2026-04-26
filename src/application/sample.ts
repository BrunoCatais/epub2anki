// application/sample.ts — Sample use case: first chapter preview

import type { GenerationConfig, Card, Chapter } from '../domain/types.js';
import { splitIntoBatches } from '../domain/candidates.js';
import { enforceRepetitionPolicy, deduplicateCards } from '../domain/dedup.js';
import { parseEpub } from '../infra/epub/parser.js';
import { createLLMClient } from '../infra/llm/client.js';
import { buildCardPrompt, parseCardResponse } from '../infra/llm/prompts.js';
import { analyzeBook } from './analyze.js';

/** Delay between batch LLM calls for rate limiting (ms). */
const BATCH_DELAY_MS = 2000;

/**
 * Minimum character count for a chapter to be considered "substantive" (i.e.
 * actual narrative content rather than front-matter like copyright, dedications,
 * editor's notes, etc.). Used by {@link findFirstSubstantiveChapter}.
 */
const MIN_SAMPLE_CHAPTER_LENGTH = 2000;

/**
 * Regex matching common chapter title patterns across western languages.
 * Catches "Capitolo 1", "Chapter 3", "Chapitre 2", "Kapitel 5", "Capítulo 4", etc.
 */
const CHAPTER_TITLE_RE =
  /cap[ií]tol|chapter|chapitre|kapitel|kapittel|hoofdstuk|глава|κεφάλαιο/i;

/**
 * Titles that look like raw filenames (e.g. "content0002.xhtml") — untitled front-matter.
 */
const FILENAME_TITLE_RE = /^[\w.-]+\.(xhtml|html|htm)$/i;

/**
 * Returns true if a chapter title looks like a real numbered/named chapter
 * rather than front-matter (preface, translator's note, dedication, etc.).
 */
function isChapterTitle(title: string): boolean {
  if (FILENAME_TITLE_RE.test(title)) return false;
  return CHAPTER_TITLE_RE.test(title);
}

/**
 * Find the first substantive chapter — one long enough to contain real
 * narrative content rather than front-matter (copyright, dedication, etc.).
 *
 * Strategy:
 * 1. Prefer the first chapter whose title matches a chapter pattern (e.g.
 *    "Capitolo 1", "Chapter 3") AND is ≥ MIN_SAMPLE_CHAPTER_LENGTH chars.
 * 2. If no chapter-titled chapter is long enough, fall back to the first
 *    chapter ≥ MIN_SAMPLE_CHAPTER_LENGTH chars (original behavior).
 * 3. Last resort: the longest chapter in the book.
 */
function findFirstSubstantiveChapter(chapters: Chapter[]): Chapter {
  // Prefer real chapter titles
  const namedChapter = chapters.find(
    (ch) =>
      ch.text.length >= MIN_SAMPLE_CHAPTER_LENGTH && isChapterTitle(ch.title),
  );
  if (namedChapter) return namedChapter;

  // Fallback: any chapter long enough
  const substantive = chapters.find(
    (ch) => ch.text.length >= MIN_SAMPLE_CHAPTER_LENGTH,
  );
  if (substantive) return substantive;

  // Last resort: longest chapter
  return chapters.reduce((longest, ch) =>
    ch.text.length > longest.text.length ? ch : longest,
  );
}

/**
 * Runs the sample use case: parses an epub, takes only the first substantive
 * chapter, runs the full NLP + LLM pipeline, and returns generated cards.
 *
 * Skips front-matter (copyright, dedication, etc.) by picking the first
 * chapter with ≥ {@link MIN_SAMPLE_CHAPTER_LENGTH} characters.
 *
 * No state management — intended for quick previews.
 *
 * @param config - Generation config with inputFile, languages, and focus mode
 * @returns Array of deduplicated cards from the first substantive chapter
 */
export async function runSample(config: GenerationConfig): Promise<Card[]> {
  // 1. Parse epub
  const content = await parseEpub(config.inputFile);

  // 2. Find the first substantive chapter (skip front-matter)
  const firstChapter = findFirstSubstantiveChapter(content.chapters);
  const sampleContent = {
    ...content,
    chapters: [firstChapter],
  };

  console.log(`[SAMPLE] Processing first chapter: "${firstChapter.title}"`);

  // 3. Run local NLP analysis on the single chapter
  const candidates = analyzeBook(sampleContent, config);

  // 4. Split into batches
  const batches = splitIntoBatches(candidates);

  if (batches.length === 0) {
    console.log('[SAMPLE] No candidates found — nothing to generate.');
    return [];
  }

  // 5. Create LLM client
  const client = createLLMClient();

  // 6. Process each batch through the LLM
  const allCards: Card[] = [];

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    const prompt = buildCardPrompt(batch, config);
    const response = await client.generate(prompt);
    const cards = parseCardResponse(response);

    allCards.push(...cards);

    console.log(
      `[SAMPLE] Batch ${i + 1}/${batches.length}... ${cards.length} cards generated`,
    );

    // Add delay between batches for rate limiting (skip after last batch)
    if (i < batches.length - 1) {
      await delay(BATCH_DELAY_MS);
    }
  }

  // 7. Apply repetition policy
  const policyCards = enforceRepetitionPolicy(allCards);

  // 8. Remove cross-batch duplicates (exact + near-duplicate fronts)
  const { cards: dedupedCards, removed } = deduplicateCards(policyCards);
  if (removed > 0) {
    console.log(`[SAMPLE] Removed ${removed} duplicate/near-duplicate cards`);
  }

  console.log(`[SAMPLE] Done! ${dedupedCards.length} cards generated`);

  return dedupedCards;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
