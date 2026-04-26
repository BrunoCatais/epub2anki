 // domain/types.ts — Single source of truth for all core types and interfaces

export interface Chapter {
  id: string;
  title: string;
  text: string;
}

export interface BookContent {
  title: string;
  author: string;
  language: string;
  chapters: Chapter[];
}

export type FocusMode = 'vocabulary' | 'grammar' | 'both';

export interface GenerationConfig {
  inputFile: string;
  bookLang: string;
  translationLang: string;
  focus: FocusMode;
  outputFile?: string;
  retryErrors?: boolean;
  maxCards?: number;
}

export interface FrequencyEntry {
  token: string;
  count: number;
}

export interface FrequencyMap {
  counts: Map<string, number>;
  ranked: FrequencyEntry[];
}

export interface Expression {
  text: string;
  tokens: string[];
  frequency: number;
  pmi: number;
}

export interface StemGroup {
  stem: string;
  forms: string[];
  frequency: number;
  contextSentences: string[];
}

export interface AnalysisResult {
  tokens: string[];
  sentences: string[];
  frequency: FrequencyMap;
  filteredTokens: string[];
  expressions: Expression[];
  stemGroups: StemGroup[];
  tokenCount: number;
  properNouns: Set<string>;
}

export type CandidateType = 'word' | 'expression' | 'grammar';

export interface Candidate {
  item: string;
  type: CandidateType;
  frequency: number;
  contextSentences: string[];
}

export interface CandidateList {
  vocab: Candidate[];
  grammar: Candidate[];
  totalCandidates: number;
}

export interface CandidateBatch {
  batchId: string;
  candidates: Candidate[];
  estimatedTokens?: number;
}

export interface Card {
  front: string;
  back: string;
  sourceItem: string;
  type: 'vocab' | 'grammar';
}

export interface CostEstimate {
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUSD: number;
  batchCount: number;
  skippedBatchCount: number;
}

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export interface LLMClient {
  generate(prompt: string): Promise<string>;
  countTokens(text: string): Promise<number>;
}

export type BatchStatus = 'pending' | 'done' | 'error';

export interface BatchState {
  batchId: string;
  status: BatchStatus;
  candidateCount: number;
  cards: Card[];
  errorMessage?: string;
  lastAttemptAt?: string;
}

export interface ProcessingState {
  version: 1;
  bookTitle: string;
  fileHash: string;
  config: {
    bookLang: string;
    translationLang: string;
    focus: FocusMode;
  };
  createdAt: string;
  updatedAt: string;
  batches: BatchState[];
  summary: {
    totalBatches: number;
    doneBatches: number;
    errorBatches: number;
    pendingBatches: number;
    totalCards: number;
  };
}

export interface BatchInfo {
  batchId: string;
  candidateCount: number;
}

export interface BatchResult {
  batchId: string;
  status: 'done' | 'error';
  cards: Card[];
  errorMessage?: string;
}

export interface StateManager {
  initialize(batches: BatchInfo[]): Promise<ProcessingState>;
  load(): Promise<ProcessingState | null>;
  markBatchDone(batchId: string, cards: Card[]): Promise<void>;
  markBatchError(batchId: string, error: string): Promise<void>;
  getStatePath(): string;
  getState(): ProcessingState;
  getErroredBatches(): BatchState[];
  getPendingBatches(): BatchState[];
  getAllCards(): Card[];
}
