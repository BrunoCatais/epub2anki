// infra/llm/prompts.ts — Prompt templates and LLM response parsing

import type { CandidateBatch, GenerationConfig, Card } from '../../domain/types.js';

/**
 * Builds the card-generation prompt for a single batch of candidates.
 * Uses the exact template from ARCHITECTURE.md section 7.
 */
export function buildCardPrompt(
  batch: CandidateBatch,
  config: GenerationConfig,
): string {
  const { sourceLang, targetLang } = config;

  // Extract only the fields the LLM needs from each candidate
  const candidatesForPrompt = batch.candidates.map((c) => ({
    item: c.item,
    type: c.type,
    frequency: c.frequency,
    contextSentences: c.contextSentences,
  }));

  const candidatesJson = JSON.stringify(candidatesForPrompt, null, 2);

  return `You are a language tutor creating Anki flashcards for a student.

Student's native language: ${sourceLang}
Language being learned: ${targetLang}

Below is a list of vocabulary items and/or grammar patterns extracted from a book,
along with example sentences from the book where each item appears.

Your task:
1. Select the items most useful for a language learner. Prioritize words and expressions
   the learner is UNLIKELY to already know — skip basic/common words that any beginner
   would recognize. Focus on:
   - Intermediate and advanced vocabulary that appears naturally in the text
   - Idiomatic expressions that are hard to guess from individual words
   - Words with nuanced meanings or false-friend potential between ${sourceLang} and ${targetLang}
   - Grammar patterns that are tricky or commonly misused by ${sourceLang} speakers
   Skip anything too obscure or highly specialized.
2. For each selected item, create 2-3 flashcard pairs:
   - Front: a short, clear sentence in ${targetLang} that demonstrates the item
   - Back: the translation in ${sourceLang}
   - Base the sentence on the provided context, but simplify if needed for a learner
3. Ensure variety — do not repeat the same sentence structure across cards.

Candidates:
${candidatesJson}

Return ONLY valid JSON:
[{"front": "...", "back": "...", "sourceItem": "...", "type": "vocab|grammar"}]`;
}

/**
 * Parses the LLM response string into an array of validated Card objects.
 *
 * - Tries `JSON.parse` first
 * - Falls back to regex extraction of `[...]` JSON array
 * - Filters out malformed cards missing required fields
 * - Throws if no valid cards are found
 */
export function parseCardResponse(response: string): Card[] {
  let parsed: unknown;

  // First attempt: direct JSON.parse
  try {
    parsed = JSON.parse(response);
  } catch {
    // Second attempt: extract JSON array from response using regex
    const match = response.match(/\[[\s\S]*\]/);
    if (!match) {
      throw new Error(
        'Failed to parse LLM response: no JSON array found in response',
      );
    }
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      throw new Error(
        'Failed to parse LLM response: extracted JSON array is malformed',
      );
    }
  }

  if (!Array.isArray(parsed)) {
    throw new Error(
      'Failed to parse LLM response: expected a JSON array, got ' +
        typeof parsed,
    );
  }

  // Validate and filter cards — empty array is valid (LLM judged all candidates as low-value)
  const validCards: Card[] = parsed.filter(isValidCard);

  return validCards;
}

/**
 * Type guard that validates a card has all required fields with correct types.
 */
function isValidCard(card: unknown): card is Card {
  if (typeof card !== 'object' || card === null) {
    return false;
  }

  const obj = card as Record<string, unknown>;

  return (
    typeof obj['front'] === 'string' &&
    obj['front'].length > 0 &&
    typeof obj['back'] === 'string' &&
    obj['back'].length > 0 &&
    typeof obj['sourceItem'] === 'string' &&
    obj['sourceItem'].length > 0 &&
    typeof obj['type'] === 'string' &&
    (obj['type'] === 'vocab' || obj['type'] === 'grammar')
  );
}
