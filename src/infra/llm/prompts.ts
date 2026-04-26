// infra/llm/prompts.ts — Prompt templates and LLM response parsing

import type { CandidateBatch, GenerationConfig, Card } from '../../domain/types.js';

/** Maps ISO 639-1 codes to full language names for clearer prompts. */
const LANG_NAMES: Record<string, string> = {
  af: 'Afrikaans', ar: 'Arabic', bg: 'Bulgarian', ca: 'Catalan',
  cs: 'Czech', da: 'Danish', de: 'German', el: 'Greek',
  en: 'English', es: 'Spanish', et: 'Estonian', fi: 'Finnish',
  fr: 'French', ga: 'Irish', gl: 'Galician', he: 'Hebrew',
  hi: 'Hindi', hr: 'Croatian', hu: 'Hungarian', id: 'Indonesian',
  it: 'Italian', ja: 'Japanese', ko: 'Korean', la: 'Latin',
  lt: 'Lithuanian', lv: 'Latvian', nl: 'Dutch', no: 'Norwegian',
  pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian',
  sk: 'Slovak', sl: 'Slovenian', sv: 'Swedish', th: 'Thai',
  tr: 'Turkish', uk: 'Ukrainian', vi: 'Vietnamese', zh: 'Chinese',
};

/** Resolves a language code to its full name, falling back to the code itself. */
function langName(code: string): string {
  return LANG_NAMES[code.toLowerCase()] ?? code;
}

/**
 * Builds the card-generation prompt for a single batch of candidates.
 *
 * The prompt instructs the LLM to:
 * - Target B1-B2 learners, skipping items an A2 student would already know
 * - Rewrite sentences in universal contexts (no verbatim book quotes)
 * - Keep sentences ≤ 12 words, produce exactly ONE card per selected item
 * - Avoid duplicates, vary structure, and double-check grammar in both languages
 */
export function buildCardPrompt(
  batch: CandidateBatch,
  config: GenerationConfig,
): string {
  const bookLang = langName(config.bookLang);
  const translationLang = langName(config.translationLang);

  // Extract only the fields the LLM needs from each candidate
  const candidatesForPrompt = batch.candidates.map((c) => ({
    item: c.item,
    type: c.type,
    frequency: c.frequency,
    contextSentences: c.contextSentences,
  }));

  const candidatesJson = JSON.stringify(candidatesForPrompt, null, 2);

  return `You are a STRICT language tutor creating Anki flashcards. Your job is to DISCARD most candidates and only keep the genuinely challenging ones.

The student speaks ${translationLang} and is learning ${bookLang}.
The source material is a book written in ${bookLang}.
Target level: B2-C1. The student already knows common vocabulary and basic grammar.

Below is a list of vocabulary items and/or grammar patterns extracted from the book,
along with example sentences where each item appears.

Your task:
1. FILTER AGGRESSIVELY — discard anything that is not truly challenging.
   DISCARD:
   - Any item where all words are among the 2000 most common words of ${bookLang}
   - Basic/high-frequency verbs used in their literal sense (be, have, do, go, say, want, can, must)
   - Simple everyday adjectives and nouns (big, small, good, bad, house, door, day, friend)
   - Any sentence an A2 student could produce or understand without effort
   - Regular verb conjugations that follow standard patterns
   - Invented words, character-specific terms, or anything too obscure

   KEEP ONLY:
   - Words that would make a B1 learner pause and look up
   - Idiomatic expressions that do NOT translate literally between ${translationLang} and ${bookLang}
   - False friends or words with nuanced meaning differences between the two languages
   - Tricky grammar: subjunctive triggers, pronoun placement, preposition choices
   - Literary or formal vocabulary not common in everyday speech

   Return cards for ALL candidates that genuinely deserve one.
   Do NOT artificially limit the count — if 15 candidates are challenging, return 15 cards.
   But return an empty array [] if nothing is genuinely challenging.

2. For each selected item, create ONE flashcard:
   - "front": a sentence in ${bookLang} — MAXIMUM 12 words. Shorter is better.
   - "back": a natural, idiomatic translation in ${translationLang} — same length constraint.
   - REWRITE the sentence. Do NOT copy book text verbatim.
      Use the context to understand meaning, then compose a short, clear sentence
      that demonstrates the word/expression in context.
   IMPORTANT: "front" MUST be in ${bookLang}. "back" MUST be in ${translationLang}. Never swap them.
   The back translation must contain NO ${bookLang} words — translate everything.

3. Quality checks:
   - Never produce the same sentence twice, even with minor word changes.
   - Each card must teach a DIFFERENT word, expression, or grammar point.
   - Vary sentence structures across cards.
   - Double-check gender agreement, conjugation, and prepositions in both languages.

BAD card (too easy — A2 level, discard):
  front: "Questo è molto importante."
  back: "Isso é muito importante."

BAD card (too easy — basic past tense, discard):
  front: "Era seduto a tavola con gli altri."
  back: "Estava sentado à mesa com os outros."

BAD card (too long, verbatim, plot-specific):
  front: "Il signor Dursley era stato svegliato all'alba da un fischio acutissimo proveniente dalla camera di suo nipote."
  back: "O Sr. Dursley tinha sido acordado ao amanhecer por um chiado agudo vindo do quarto de seu sobrinho."

GOOD card (challenging vocabulary — literary):
  front: "Un fischio acutissimo lo svegliò all'alba."
  back: "Um assobio agudo o acordou ao amanhecer."

GOOD card (challenging — idiomatic expression):
  front: "Non ne poteva più di aspettare."
  back: "Não aguentava mais esperar."

GOOD card (challenging — false friend / nuance):
  front: "Ha provato a convincerlo, ma invano."
  back: "Tentou convencê-lo, mas em vão."

Candidates:
${candidatesJson}

Return ONLY valid JSON:
[{"front": "sentence in ${bookLang}", "back": "translation in ${translationLang}", "sourceItem": "...", "type": "vocab|grammar"}]`;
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
