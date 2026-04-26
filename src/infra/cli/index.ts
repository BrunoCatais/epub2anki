// infra/cli/index.ts — Commander.js program definition

import { basename, join } from 'node:path';
import { Command } from 'commander';

import type { FocusMode, GenerationConfig } from '../../domain/types.js';
import { runSample } from '../../application/sample.js';
import { runGenerate } from '../../application/generate.js';
import { writeCSV } from '../output/csv.js';

/**
 * Returns the default output path for the sample command.
 * Uses `<bookname>-sample.csv` (different from generate's `<bookname>-cards.csv`).
 */
function getSampleOutputPath(inputFile: string): string {
  const name = basename(inputFile).replace(/\.epub$/i, '');
  return join(process.cwd(), `${name}-sample.csv`);
}

/**
 * Validates that the given file argument ends with `.epub`.
 * Throws a commander-friendly error if not.
 */
function validateEpubFile(file: string): void {
  if (!file.endsWith('.epub')) {
    console.error(`Error: Input file must be an .epub file, got "${file}"`);
    process.exit(1);
  }
}

/**
 * Creates and configures the Commander.js program with `sample` and `generate` subcommands.
 */
export function createProgram(): Command {
  const program = new Command();

  program
    .name('book-cards')
    .version('0.1.0')
    .description('Anki deck generator from epub books for language learning');

  // --- sample command ---
  program
    .command('sample')
    .description('First chapter preview — ~10-20 cards')
    .argument('<file>', 'Path to .epub file')
    .requiredOption('--book-lang <lang>', 'Book language code (card front)')
    .requiredOption('--translation-lang <lang>', 'Translation language code (card back)')
    .option('--focus <mode>', 'vocabulary | grammar | both', 'both')
    .option('--output <path>', 'Output file path')
    .option('--max-cards <number>', 'Maximum number of cards to generate', parseInt)
    .action(async (file: string, opts: { bookLang: string; translationLang: string; focus: string; output?: string; maxCards?: number }) => {
      try {
        validateEpubFile(file);

        if (!isFocusMode(opts.focus)) {
          console.error(`Error: --focus must be one of: vocabulary, grammar, both. Got "${opts.focus}"`);
          process.exit(1);
        }

        const config: GenerationConfig = {
          inputFile: file,
          bookLang: opts.bookLang,
          translationLang: opts.translationLang,
          focus: opts.focus,
          maxCards: opts.maxCards,
        };

        const cards = await runSample(config);

        const outputPath = opts.output ?? getSampleOutputPath(file);
        await writeCSV(cards, outputPath);

        console.log(`Sample written to ${outputPath} (${cards.length} cards)`);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Error: ${message}`);
        process.exit(1);
      }
    });

  // --- generate command ---
  program
    .command('generate')
    .description('Full book processing')
    .argument('<file>', 'Path to .epub file')
    .requiredOption('--book-lang <lang>', 'Book language code (card front)')
    .requiredOption('--translation-lang <lang>', 'Translation language code (card back)')
    .option('--focus <mode>', 'vocabulary | grammar | both', 'both')
    .option('--output <path>', 'Output file path')
    .option('--max-cards <number>', 'Maximum number of cards to generate', parseInt)
    .option('--retry-errors', 'Retry only previously failed batches')
    .action(async (file: string, opts: { bookLang: string; translationLang: string; focus: string; output?: string; maxCards?: number; retryErrors?: boolean }) => {
      try {
        validateEpubFile(file);

        if (!isFocusMode(opts.focus)) {
          console.error(`Error: --focus must be one of: vocabulary, grammar, both. Got "${opts.focus}"`);
          process.exit(1);
        }

        const config: GenerationConfig = {
          inputFile: file,
          bookLang: opts.bookLang,
          translationLang: opts.translationLang,
          focus: opts.focus,
          outputFile: opts.output,
          maxCards: opts.maxCards,
          retryErrors: opts.retryErrors ?? false,
        };

        await runGenerate(config);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Error: ${message}`);
        process.exit(1);
      }
    });

  return program;
}

function isFocusMode(value: string): value is FocusMode {
  return value === 'vocabulary' || value === 'grammar' || value === 'both';
}
