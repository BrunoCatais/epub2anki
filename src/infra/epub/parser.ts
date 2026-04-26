// infra/epub/parser.ts — Epub loading and chapter extraction

import { EPub } from 'epub2';
import { existsSync } from 'node:fs';
import type { BookContent, Chapter } from '../../domain/types.js';
import { htmlToPlaintext } from './html-to-text.js';

/** epub2 instance type (workaround for epub2's namespace/type mismatch) */
type EPubInstance = InstanceType<typeof EPub>;

/** Minimum character count for a chapter to be included (after HTML stripping). */
const MIN_CHAPTER_LENGTH = 50;

/**
 * Parses an epub file and extracts all chapters as plaintext.
 *
 * @param filePath - Absolute or relative path to the .epub file
 * @returns A {@link BookContent} object with metadata and chapters
 * @throws If the file doesn't exist, the epub is invalid, or no chapters are found
 */
export async function parseEpub(filePath: string): Promise<BookContent> {
  if (!existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const epub = await openEpub(filePath);

  const title = epub.metadata?.title ?? 'Unknown Title';
  const author = epub.metadata?.creator ?? 'Unknown Author';
  const language = epub.metadata?.language ?? 'en';

  // Build a lookup from href → toc title for chapter title resolution
  const tocTitleByHref = buildTocTitleMap(epub);

  const chapters: Chapter[] = [];

  for (const spineItem of epub.flow) {
    const id = spineItem.id;
    if (!id) continue;

    let html: string;
    try {
      html = await getChapterContent(epub, id);
    } catch {
      // Skip chapters that can't be read (e.g. non-XHTML items)
      continue;
    }

    const text = htmlToPlaintext(html);

    if (text.length < MIN_CHAPTER_LENGTH) {
      continue;
    }

    // Resolve title: prefer TOC title, fall back to href-based lookup, then id
    const chapterTitle =
      spineItem.title ||
      (spineItem.href ? tocTitleByHref.get(normalizeHref(spineItem.href)) : undefined) ||
      id;

    chapters.push({ id, title: chapterTitle, text });
  }

  if (chapters.length === 0) {
    throw new Error(
      `No chapters found in epub: ${filePath}. The file may be empty or contain only very short sections.`,
    );
  }

  return { title, author, language, chapters };
}

/**
 * Opens and parses an epub file, returning the parsed EPub instance.
 * Wraps the callback-based API in a Promise.
 */
function openEpub(filePath: string): Promise<EPubInstance> {
  return new Promise((resolve, reject) => {
    const epub = new EPub(filePath);

    epub.on('end', () => {
      resolve(epub);
    });

    epub.on('error', (err: Error) => {
      reject(new Error(`Invalid epub file: ${filePath} — ${err.message}`));
    });

    epub.parse();
  });
}

/**
 * Retrieves the HTML content of a chapter by its manifest id.
 * Wraps the callback-based `getChapter` in a Promise.
 */
function getChapterContent(epub: EPubInstance, chapterId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    epub.getChapter(chapterId, (error: Error, text?: string) => {
      if (error) {
        reject(error);
      } else {
        resolve(text ?? '');
      }
    });
  });
}

/**
 * Builds a map from normalized href → title using the epub's table of contents.
 * This allows matching spine items to their TOC titles by href.
 */
function buildTocTitleMap(epub: EPubInstance): Map<string, string> {
  const map = new Map<string, string>();

  if (!epub.toc) return map;

  for (const tocItem of epub.toc) {
    if (tocItem.href && tocItem.title) {
      map.set(normalizeHref(tocItem.href), tocItem.title);
    }
  }

  return map;
}

/**
 * Normalizes an href by stripping any fragment identifier (#...).
 */
function normalizeHref(href: string): string {
  const hashIndex = href.indexOf('#');
  return hashIndex >= 0 ? href.substring(0, hashIndex) : href;
}
