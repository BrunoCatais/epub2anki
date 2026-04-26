import { createHash } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join, basename } from 'node:path';

import type {
  GenerationConfig,
  StateManager,
  BatchInfo,
  ProcessingState,
  BatchState,
  Card,
} from '../../domain/types.js';

function slugify(filename: string): string {
  return basename(filename)
    .replace(/\.epub$/i, '')
    .toLowerCase()
    .replace(/\s+/g, '-');
}

function recalculateSummary(state: ProcessingState): void {
  const total = state.batches.length;
  const done = state.batches.filter((b) => b.status === 'done').length;
  const error = state.batches.filter((b) => b.status === 'error').length;
  const pending = state.batches.filter((b) => b.status === 'pending').length;
  const cards = state.batches
    .filter((b) => b.status === 'done')
    .reduce((sum, b) => sum + b.cards.length, 0);

  state.summary = {
    totalBatches: total,
    doneBatches: done,
    errorBatches: error,
    pendingBatches: pending,
    totalCards: cards,
  };
}

async function atomicWrite(filePath: string, data: string): Promise<void> {
  const tmpPath = `${filePath}.tmp`;
  await writeFile(tmpPath, data, 'utf-8');
  await rename(tmpPath, filePath);
}

export function createStateManager(
  config: GenerationConfig,
  fileHash: string,
  bookTitle: string,
): StateManager {
  const slug = slugify(config.inputFile);
  const stateDir = join(process.cwd(), '.book-cards');
  const statePath = join(stateDir, `${slug}.state.json`);

  let state: ProcessingState;

  async function ensureDir(): Promise<void> {
    await mkdir(stateDir, { recursive: true });
  }

  async function flush(): Promise<void> {
    await ensureDir();
    const json = JSON.stringify(state, null, 2);
    await atomicWrite(statePath, json);
  }

  const manager: StateManager = {
    async initialize(batches: BatchInfo[]): Promise<ProcessingState> {
      const now = new Date().toISOString();

      state = {
        version: 1,
        bookTitle,
        fileHash,
        config: {
          bookLang: config.bookLang,
          translationLang: config.translationLang,
          focus: config.focus,
        },
        createdAt: now,
        updatedAt: now,
        batches: batches.map((b) => ({
          batchId: b.batchId,
          status: 'pending' as const,
          candidateCount: b.candidateCount,
          cards: [],
        })),
        summary: {
          totalBatches: 0,
          doneBatches: 0,
          errorBatches: 0,
          pendingBatches: 0,
          totalCards: 0,
        },
      };

      recalculateSummary(state);
      await flush();
      return state;
    },

    async load(): Promise<ProcessingState | null> {
      try {
        const raw = await readFile(statePath, 'utf-8');
        state = JSON.parse(raw) as ProcessingState;
        return state;
      } catch (err: unknown) {
        if (
          err instanceof Error &&
          'code' in err &&
          (err as NodeJS.ErrnoException).code === 'ENOENT'
        ) {
          return null;
        }
        throw err;
      }
    },

    async markBatchDone(batchId: string, cards: Card[]): Promise<void> {
      const batch = state.batches.find((b) => b.batchId === batchId);
      if (!batch) {
        throw new Error(`Batch not found: ${batchId}`);
      }

      batch.status = 'done';
      batch.cards = cards;
      batch.errorMessage = undefined;
      batch.lastAttemptAt = new Date().toISOString();

      recalculateSummary(state);
      state.updatedAt = new Date().toISOString();
      await flush();
    },

    async markBatchError(batchId: string, error: string): Promise<void> {
      const batch = state.batches.find((b) => b.batchId === batchId);
      if (!batch) {
        throw new Error(`Batch not found: ${batchId}`);
      }

      batch.status = 'error';
      batch.errorMessage = error;
      batch.lastAttemptAt = new Date().toISOString();

      recalculateSummary(state);
      state.updatedAt = new Date().toISOString();
      await flush();
    },

    getStatePath(): string {
      return statePath;
    },

    getState(): ProcessingState {
      return state;
    },

    getErroredBatches(): BatchState[] {
      return state.batches.filter((b) => b.status === 'error');
    },

    getPendingBatches(): BatchState[] {
      return state.batches.filter((b) => b.status === 'pending');
    },

    getAllCards(): Card[] {
      return state.batches
        .filter((b) => b.status === 'done')
        .flatMap((b) => b.cards);
    },
  };

  return manager;
}

export async function computeFileHash(filePath: string): Promise<string> {
  const content = await readFile(filePath);
  const hash = createHash('sha256').update(content).digest('hex');
  return `sha256:${hash}`;
}
