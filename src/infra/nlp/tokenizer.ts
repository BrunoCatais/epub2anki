// infra/nlp/tokenizer.ts — Language-aware tokenization using `natural`

import natural from 'natural';

const {
  AggressiveTokenizer,
  AggressiveTokenizerFr,
  AggressiveTokenizerDe,
  AggressiveTokenizerEs,
  AggressiveTokenizerIt,
  AggressiveTokenizerPt,
  AggressiveTokenizerRu,
  AggressiveTokenizerNl,
  AggressiveTokenizerNo,
  AggressiveTokenizerSv,
  AggressiveTokenizerPl,
  AggressiveTokenizerFa,
  AggressiveTokenizerHi,
  AggressiveTokenizerUk,
  AggressiveTokenizerVi,
  AggressiveTokenizerId,
  WordTokenizer,
} = natural;

type TokenizerInstance = { tokenize(text: string): string[] };

const PUNCTUATION_RE = /^[\p{P}\p{S}]+$/u;
const NUMBER_RE = /^\d+$/;

/**
 * Map of ISO 639-1 language codes to `natural` tokenizer constructors.
 * Falls back to the generic {@link WordTokenizer} for unsupported languages.
 */
const tokenizerMap: Record<string, new () => TokenizerInstance> = {
  en: AggressiveTokenizer,
  fr: AggressiveTokenizerFr,
  de: AggressiveTokenizerDe,
  es: AggressiveTokenizerEs,
  it: AggressiveTokenizerIt,
  pt: AggressiveTokenizerPt,
  ru: AggressiveTokenizerRu,
  nl: AggressiveTokenizerNl,
  no: AggressiveTokenizerNo,
  sv: AggressiveTokenizerSv,
  pl: AggressiveTokenizerPl,
  fa: AggressiveTokenizerFa,
  hi: AggressiveTokenizerHi,
  uk: AggressiveTokenizerUk,
  vi: AggressiveTokenizerVi,
  id: AggressiveTokenizerId,
};

/**
 * Tokenize {@link text} using a language-specific aggressive tokenizer from
 * the `natural` package. Tokens are lowercased and stripped of pure
 * punctuation / numeric-only entries.
 *
 * @param text  - Raw input text
 * @param lang  - ISO 639-1 language code (e.g. `'fr'`, `'en'`)
 * @returns Array of cleaned, lowercase tokens
 */
export function tokenize(text: string, lang: string): string[] {
  const Ctor = tokenizerMap[lang] ?? WordTokenizer;
  const tokenizer = new Ctor();
  const raw = tokenizer.tokenize(text) ?? [];

  return raw
    .map((t) => t.toLowerCase())
    .filter((t) => !PUNCTUATION_RE.test(t) && !NUMBER_RE.test(t));
}
