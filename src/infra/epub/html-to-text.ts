// infra/epub/html-to-text.ts — HTML to plaintext conversion

import { convert } from 'html-to-text';

/**
 * Converts HTML content to clean plaintext.
 *
 * - Strips all HTML tags
 * - Preserves paragraph breaks (double newline)
 * - Collapses excessive whitespace
 * - Trims leading/trailing whitespace
 */
export function htmlToPlaintext(html: string): string {
  const text = convert(html, {
    wordwrap: false,
    selectors: [
      { selector: 'a', options: { ignoreHref: true } },
      { selector: 'img', format: 'skip' },
      { selector: 'h1', options: { uppercase: false } },
      { selector: 'h2', options: { uppercase: false } },
      { selector: 'h3', options: { uppercase: false } },
      { selector: 'h4', options: { uppercase: false } },
      { selector: 'h5', options: { uppercase: false } },
      { selector: 'h6', options: { uppercase: false } },
      { selector: 'table', format: 'skip' },
    ],
  });

  // Normalize whitespace: collapse 3+ newlines into double newline (paragraph break)
  const normalized = text
    .replace(/[ \t]+/g, ' ')           // collapse horizontal whitespace
    .replace(/ ?\n ?/g, '\n')          // trim spaces around newlines
    .replace(/\n{3,}/g, '\n\n')        // collapse excessive blank lines
    .trim();

  return normalized;
}
