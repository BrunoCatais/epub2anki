import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, basename, join } from 'node:path';
import { stringify } from 'csv-stringify/sync';

import type { Card } from '../../domain/types.js';

export async function writeCSV(
  cards: Card[],
  outputPath: string,
): Promise<void> {
  const rows = cards.map((card) => [card.front, card.back]);

  const csv = stringify(rows, {
    header: true,
    columns: ['front', 'back'],
    delimiter: ';',
    quoted: true,
  });

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, csv, 'utf-8');
}

export function getDefaultOutputPath(inputFile: string): string {
  const name = basename(inputFile).replace(/\.epub$/i, '');
  return join(process.cwd(), `${name}-cards.csv`);
}
