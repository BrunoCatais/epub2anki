// infra/nlp/stopwords.ts — Stopword filtering using the `stopword` package

import { removeStopwords } from 'stopword';
import * as sw from 'stopword';

/**
 * Map of ISO 639-1 language codes to ISO 639-3 keys used by the `stopword`
 * package (which exports language arrays like `eng`, `fra`, `deu`, etc.).
 */
const langToStopwords: Record<string, string> = {
  af: 'afr',
  ar: 'ara',
  bn: 'ben',
  br: 'bre',
  bg: 'bul',
  ca: 'cat',
  cs: 'ces',
  da: 'dan',
  de: 'deu',
  el: 'ell',
  en: 'eng',
  eo: 'epo',
  et: 'est',
  eu: 'eus',
  fa: 'fas',
  fi: 'fin',
  fr: 'fra',
  ga: 'gle',
  gl: 'glg',
  gu: 'guj',
  ha: 'hau',
  he: 'heb',
  hi: 'hin',
  hr: 'hrv',
  hu: 'hun',
  hy: 'hye',
  id: 'ind',
  it: 'ita',
  ja: 'jpn',
  ko: 'kor',
  ku: 'kur',
  la: 'lat',
  lv: 'lav',
  lt: 'lit',
  mr: 'mar',
  ms: 'msa',
  my: 'mya',
  nl: 'nld',
  nb: 'nob',
  no: 'nob',
  pl: 'pol',
  pt: 'por',
  ro: 'ron',
  ru: 'rus',
  sk: 'slk',
  sl: 'slv',
  so: 'som',
  st: 'sot',
  es: 'spa',
  sw: 'swa',
  sv: 'swe',
  tl: 'tgl',
  th: 'tha',
  tr: 'tur',
  uk: 'ukr',
  ur: 'urd',
  vi: 'vie',
  yo: 'yor',
  zh: 'zho',
  zu: 'zul',
};

/**
 * Filter stopwords from a token array based on the given language code.
 *
 * Uses the `stopword` package which supports 60+ languages.  If the language
 * is not supported a warning is logged and the original tokens are returned
 * unchanged.
 *
 * @param tokens - Array of lowercased tokens
 * @param lang   - ISO 639-1 language code (e.g. `'fr'`, `'en'`)
 * @returns Filtered token array with stopwords removed
 */
export function filterStopwords(tokens: string[], lang: string): string[] {
  const key = langToStopwords[lang];

  if (!key) {
    console.warn(
      `[stopwords] Unsupported language "${lang}" — returning tokens unchanged`,
    );
    return tokens;
  }

  const stopwordList = (sw as unknown as Record<string, string[]>)[key];

  if (!stopwordList) {
    console.warn(
      `[stopwords] Stopword list "${key}" not found in package — returning tokens unchanged`,
    );
    return tokens;
  }

  return removeStopwords(tokens, stopwordList);
}
