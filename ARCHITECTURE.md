# book-cards — Architecture

> See [`SPEC.md`](SPEC.md) for the product specification.

---

## 1. Project Structure

Lean Clean Architecture with three layers at `src/`:

- **`domain/`** — Pure business logic. Imports nothing from other layers or npm packages.
- **`application/`** — Use cases and orchestration. Imports `domain/` and `infra/`.
- **`infra/`** — External world: CLI, libraries, APIs, file I/O. Imports `domain/` for types only.

```
book-cards/
├── src/
│   ├── index.ts                        # Entry point — wires CLI to use cases
│   │
│   ├── domain/
│   │   ├── types.ts                    # All core types and interfaces
│   │   ├── frequency.ts               # Frequency counting and ranking
│   │   ├── candidates.ts              # Builds candidate list from analysis results
│   │   └── dedup.ts                   # Repetition policy — max 2-3 cards per item
│   │
│   ├── application/
│   │   ├── sample.ts                   # Sample use case — first chapter preview
│   │   ├── generate.ts                 # Generate use case — full book pipeline
│   │   ├── analyze.ts                  # Orchestrates local NLP analysis steps
│   │   └── cost-estimator.ts           # Cost estimation logic
│   │
│   └── infra/
│       ├── cli/
│       │   └── index.ts                # Commander.js program definition
│       ├── epub/
│       │   ├── parser.ts               # epub lib — chapter extraction
│       │   └── html-to-text.ts         # HTML stripping and normalization
│       ├── nlp/
│       │   ├── tokenizer.ts            # natural — language-aware tokenizers
│       │   ├── stopwords.ts            # stopword package — 60+ languages
│       │   ├── ngrams.ts              # natural — NGrams + PMI scoring
│       │   ├── sentences.ts            # Sentence boundary detection + context pairing
│       │   └── stemmer.ts              # natural — stem group detection
│       ├── llm/
│       │   ├── client.ts               # Gemini API client wrapper
│       │   ├── prompts.ts              # Prompt templates
│       │   ├── cost.ts                 # Token counting via Gemini SDK
│       │   └── retry.ts               # Retry with exponential backoff
│       ├── state/
│       │   ├── manager.ts              # Checkpoint read/write to .book-cards/
│       │   └── reconciler.ts           # Merge retried batch results
│       └── output/
│           └── csv.ts                  # Semicolon-delimited CSV writer
│
├── .book-cards/                         # Runtime — created in cwd at runtime
│   └── <book>.state.json
├── package.json
├── tsconfig.json
├── .env.example
├── SPEC.md
└── ARCHITECTURE.md
```

### Layer Responsibilities

| Layer | What goes here | Dependency rule |
|-------|----------------|-----------------|
| **Domain** | Core types, frequency counting, candidate building, dedup. Pure TypeScript. | Imports nothing |
| **Application** | Use cases: sample, generate. Orchestration: analyze, cost-estimator. | Imports domain + infra |
| **Infra** | CLI, epub parsing, NLP libs, Gemini API, state persistence, CSV output. | Imports domain for types |

---

## 2. Hybrid Pipeline

### Philosophy

- **Local processing** does all mechanical work: tokenization, frequency, n-grams, stemming, sentence extraction, candidate building.
- **LLM** does only the intelligent work: selecting useful candidates, translating, adapting sentences.
- **Result:** ~70-80% fewer tokens sent to the LLM.

```mermaid
flowchart LR
    A[Epub text] --> B[Local NLP: tokenize + analyze]
    B --> C[Candidate list with context sentences]
    C --> D[LLM: select + translate + adapt]
    D --> E[Anki cards CSV]
```

### What runs locally — free

- Word tokenization via `natural` (language-aware)
- Frequency counting and ranking
- Stopword filtering via `stopword` (60+ languages)
- N-gram / collocation detection for expressions
- Stem-based grouping of word forms for grammar candidates
- Sentence boundary detection and context pairing
- Candidate building and pre-filtering

### What the LLM does — paid

- Select the most relevant candidates (prioritize words learner likely doesn't know)
- Translate and simplify context sentences
- Generate 2-3 flashcard sentence pairs per selected item
- Label grammar patterns in grammar/both mode

---

## 3. Module Responsibilities

### Domain Layer

#### `domain/types.ts`

Single source of truth for all types: `BookContent`, `Chapter`, `GenerationConfig`, `FocusMode`, `Card`, `Candidate`, `CandidateList`, `CandidateBatch`, `FrequencyMap`, `Expression`, `StemGroup`, `AnalysisResult`, `CostEstimate`, `ProcessingState`, `BatchState`, `BatchInfo`, `BatchResult`, `StateManager`, `LLMClient`, `RetryOptions`.

#### `domain/frequency.ts`

Counts token occurrences, returns frequency map and sorted ranking. Pure function.

- `countFrequency(tokens: string[]): FrequencyMap`

#### `domain/candidates.ts`

Aggregates analysis results into a structured candidate list. Pre-filters: deduplicates, balances by frequency and variety, limits count.

- `buildCandidates(analysis: AnalysisResult, config: GenerationConfig): CandidateList`

#### `domain/dedup.ts`

Enforces repetition policy: max 2-3 cards per word/expression, each with different sentences.

- `enforceRepetitionPolicy(cards: Card[]): Card[]`

### Application Layer

#### `application/sample.ts`

Sample use case. First chapter only, no state management.

- `runSample(config: GenerationConfig): Promise<Card[]>`

#### `application/generate.ts`

Full generation use case. Orchestrates: parse → analyze → batch → state check → cost estimate → LLM calls with checkpointing → dedup → CSV output.

- `runGenerate(config: GenerationConfig): Promise<void>`

#### `application/analyze.ts`

Orchestrates all local NLP steps. Calls infra NLP modules, combines into `AnalysisResult`, then uses `domain/candidates` to produce the final list.

- `analyzeBook(content: BookContent, config: GenerationConfig): CandidateList`

#### `application/cost-estimator.ts`

Builds prompts for pending batches, uses LLM client's `countTokens()` to estimate cost.

- `estimateCost(batches: CandidateBatch[], config: GenerationConfig): Promise<CostEstimate>`

### Infra Layer

#### `infra/cli/index.ts`

Commander.js program. Parses args into `GenerationConfig`, calls application use cases.

#### `infra/epub/parser.ts`

Wraps `epub` package. Returns `BookContent` with chapters.

#### `infra/epub/html-to-text.ts`

Wraps `html-to-text`. Strips HTML, normalizes whitespace.

#### `infra/nlp/tokenizer.ts`

`natural`'s language-aware tokenizers. Selects tokenizer by language code.

#### `infra/nlp/stopwords.ts`

`stopword` package. Filters common function words by language.

#### `infra/nlp/ngrams.ts`

`natural`'s `NGrams` + PMI scoring to detect multi-word expressions.

#### `infra/nlp/sentences.ts`

Sentence boundary detection. Context pairing (find sentences containing a word).

#### `infra/nlp/stemmer.ts`

`natural`'s language-specific stemmers. Groups word forms sharing a stem into `StemGroup[]` for grammar candidate generation.

#### `infra/llm/client.ts`

Thin wrapper around `@google/generative-ai`. Exposes `generate()` and `countTokens()`.

#### `infra/llm/prompts.ts`

Prompt templates. Single prompt per batch.

#### `infra/llm/cost.ts`

Token counting via Gemini SDK's `countTokens()`.

#### `infra/llm/retry.ts`

Generic retry with exponential backoff and jitter.

#### `infra/state/manager.ts`

Checkpoint/resume lifecycle. Reads/writes `.book-cards/<book>.state.json`.

#### `infra/state/reconciler.ts`

Merges retried batch results into existing state for `--retry-errors`.

#### `infra/output/csv.ts`

Formats `Card[]` as semicolon-delimited CSV. Writes to file.

---

## 4. Data Flow

### Pipeline Diagram

```mermaid
flowchart TD
    A[.epub file] --> B[infra/epub/parser]
    B --> C[BookContent]

    subgraph application/analyze — local, free
        C --> D1[infra/nlp/tokenizer]
        C --> D2[infra/nlp/sentences]
        D1 --> D3[domain/frequency]
        D1 --> D4[infra/nlp/stopwords]
        D3 --> D5[infra/nlp/ngrams]
        D2 --> D6[infra/nlp/stemmer]
        D3 --> D7[domain/candidates]
        D4 --> D7
        D5 --> D7
        D6 --> D7
        D2 --> D7
    end

    D7 --> E[CandidateList]
    E --> F[Split into batches]
    F --> G[CandidateBatch array]

    G --> CHECK{State file exists?}
    CHECK -- Yes --> RESUME[Load state, filter to pending]
    CHECK -- No --> INIT[Create new state]
    RESUME --> H
    INIT --> H

    H[infra/llm/prompts] --> I[infra/llm/client — Gemini API]
    I --> J[Cards for batch]

    J --> SAVE[infra/state/manager — checkpoint]
    SAVE --> NEXT{More batches?}
    NEXT -- Yes --> H
    NEXT -- No --> K

    I -- Error after retries --> ERR[Mark error, continue]
    ERR --> NEXT

    K[domain/dedup]
    K --> L[Final cards]
    L --> M[infra/output/csv]
    M --> N[.csv file]
```

### Step-by-step

| Step | Layer | Module | Input | Output |
|------|-------|--------|-------|--------|
| 1 | Infra | `infra/epub/parser` | .epub file | `BookContent` |
| 2 | Infra | `infra/epub/html-to-text` | Chapter HTML | Plaintext |
| 3 | Infra | `infra/nlp/tokenizer` | Plaintext | Token arrays |
| 4 | Infra | `infra/nlp/sentences` | Plaintext | Sentence arrays |
| 5 | Domain | `domain/frequency` | Tokens | Frequency map |
| 6 | Infra | `infra/nlp/stopwords` | Tokens + lang | Filtered tokens |
| 7 | Infra | `infra/nlp/ngrams` | Text + frequency | Expressions |
| 8 | Infra | `infra/nlp/stemmer` | Tokens + sentences | Stem groups |
| 9 | Domain | `domain/candidates` | All analysis | `CandidateList` |
| 10 | App | `application/analyze` | Candidates | `CandidateBatch[]` |
| 11 | Infra | `infra/state/manager` | Batches + config | `ProcessingState` |
| 12 | Infra | `infra/llm/prompts` | Batch + config | Prompt string |
| 13 | Infra | `infra/llm/client` | Prompt | `Card[]` **(LLM call)** |
| 14 | Infra | `infra/state/manager` | Batch result | State checkpoint |
| 15 | Domain | `domain/dedup` | All cards | Deduplicated cards |
| 16 | Infra | `infra/output/csv` | Cards | CSV file |

**Only step 13 calls the LLM.** Everything else runs locally.

### Flows

**Sample:** Parse epub → first chapter only → local analysis → LLM → dedup → CSV. No state, no cost prompt.

**Generate:** Parse epub → all chapters → local analysis → check state → cost estimate → confirm → LLM with checkpointing → dedup → CSV.

**Resume:** Re-run same `generate` command → detects state → shows progress → estimates remaining cost → continues from pending batches.

**Retry errors:** `--retry-errors` → loads state → re-processes errored batches only → merges → regenerates CSV.

---

## 5. Key Types

```typescript
// domain/types.ts

interface Chapter {
  id: string;
  title: string;
  text: string;
}

interface BookContent {
  title: string;
  author: string;
  language: string;
  chapters: Chapter[];
}

type FocusMode = 'vocabulary' | 'grammar' | 'both';

interface GenerationConfig {
  inputFile: string;
  sourceLang: string;
  targetLang: string;
  focus: FocusMode;
  outputFile?: string;
  retryErrors?: boolean;
}

interface FrequencyMap {
  counts: Map<string, number>;
  ranked: FrequencyEntry[];
}

interface FrequencyEntry {
  token: string;
  count: number;
}

interface Expression {
  text: string;
  tokens: string[];
  frequency: number;
  pmi: number;
}

interface StemGroup {
  stem: string;
  forms: string[];
  frequency: number;
  contextSentences: string[];
}

interface AnalysisResult {
  tokens: string[];
  sentences: string[];
  frequency: FrequencyMap;
  filteredTokens: string[];
  expressions: Expression[];
  stemGroups: StemGroup[];
}

type CandidateType = 'word' | 'expression' | 'grammar';

interface Candidate {
  item: string;
  type: CandidateType;
  frequency: number;
  contextSentences: string[];
}

interface CandidateList {
  vocab: Candidate[];
  grammar: Candidate[];
  totalCandidates: number;
}

interface CandidateBatch {
  batchId: string;
  candidates: Candidate[];
  estimatedTokens?: number;
}

interface Card {
  front: string;
  back: string;
  sourceItem: string;
  type: 'vocab' | 'grammar';
}

interface CostEstimate {
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUSD: number;
  batchCount: number;
  skippedBatchCount: number;
}

interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

interface LLMClient {
  generate(prompt: string): Promise<string>;
  countTokens(text: string): Promise<number>;
}

type BatchStatus = 'pending' | 'done' | 'error';

interface BatchState {
  batchId: string;
  status: BatchStatus;
  candidateCount: number;
  cards: Card[];
  errorMessage?: string;
  lastAttemptAt?: string;
}

interface ProcessingState {
  version: 1;
  bookTitle: string;
  fileHash: string;
  config: {
    sourceLang: string;
    targetLang: string;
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

interface BatchInfo {
  batchId: string;
  candidateCount: number;
}

interface BatchResult {
  batchId: string;
  status: 'done' | 'error';
  cards: Card[];
  errorMessage?: string;
}

interface StateManager {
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
```

---

## 6. State Management

### Principles

1. **No work lost.** Checkpoint after every batch.
2. **Auto-resume.** `generate` detects existing state automatically.
3. **Errors isolated.** Failed batches marked, processing continues.
4. **Human-readable.** State file is formatted JSON.

### State File

Located at `.book-cards/<book-slug>.state.json`:

```json
{
  "version": 1,
  "bookTitle": "Le Petit Prince",
  "fileHash": "sha256:a3f2b8c1...",
  "config": { "sourceLang": "en", "targetLang": "fr", "focus": "both" },
  "createdAt": "2025-01-15T10:30:00Z",
  "updatedAt": "2025-01-15T10:45:12Z",
  "batches": [
    {
      "batchId": "batch-001",
      "status": "done",
      "candidateCount": 25,
      "cards": [{ "front": "...", "back": "...", "sourceItem": "...", "type": "vocab" }],
      "lastAttemptAt": "2025-01-15T10:31:05Z"
    },
    {
      "batchId": "batch-005",
      "status": "error",
      "candidateCount": 20,
      "cards": [],
      "errorMessage": "API returned 503 after 3 retries",
      "lastAttemptAt": "2025-01-15T10:42:30Z"
    },
    {
      "batchId": "batch-010",
      "status": "pending",
      "candidateCount": 22,
      "cards": []
    }
  ],
  "summary": {
    "totalBatches": 15, "doneBatches": 10, "errorBatches": 2,
    "pendingBatches": 3, "totalCards": 342
  }
}
```

### Checkpoint Flow

```mermaid
flowchart TD
    START[generate invoked] --> LOCAL[Local analysis]
    LOCAL --> BATCH[Build batches]
    BATCH --> HASH[Hash epub]
    HASH --> LOOK{State exists?}

    LOOK -- No --> CREATE[New state, all pending]
    LOOK -- Yes --> LOAD[Load state]
    LOAD --> MATCH{Hash + config match?}
    MATCH -- No --> WARN[Warn mismatch]
    WARN --> CHOICE{User choice}
    CHOICE -- Overwrite --> CREATE
    CHOICE -- Abort --> EXIT[Exit]
    MATCH -- Yes --> SHOW[Show resume summary]

    CREATE --> COST
    SHOW --> COST

    COST[Estimate cost] --> CONFIRM{Confirm?}
    CONFIRM -- No --> EXIT
    CONFIRM -- Yes --> PROCESS

    PROCESS[Process batches] --> LLM[Send to LLM]
    LLM -- OK --> DONE[Save cards, mark done, flush]
    LLM -- Fail --> FAIL[Mark error, flush]
    DONE --> MORE{More?}
    FAIL --> MORE
    MORE -- Yes --> LLM
    MORE -- No --> DEDUP[Dedup + CSV + report]
```

### Graceful Shutdown

On `SIGINT`: wait for in-flight call, flush state, print resume instructions.

---

## 7. LLM Integration

### Single Prompt Per Batch

The LLM receives a structured candidate list, not raw text. One prompt per batch.

### Prompt Template

```
You are a language tutor creating Anki flashcards for a student.

Student's native language: {sourceLang}
Language being learned: {targetLang}

Below is a list of vocabulary items and/or grammar patterns extracted from a book,
along with example sentences from the book where each item appears.

Your task:
1. Select the items most useful for a language learner. Prioritize words and expressions
   the learner is UNLIKELY to already know — skip basic/common words that any beginner
   would recognize. Focus on:
   - Intermediate and advanced vocabulary that appears naturally in the text
   - Idiomatic expressions that are hard to guess from individual words
   - Words with nuanced meanings or false-friend potential between {sourceLang} and {targetLang}
   - Grammar patterns that are tricky or commonly misused by {sourceLang} speakers
   Skip anything too obscure or highly specialized.
2. For each selected item, create 2-3 flashcard pairs:
   - Front: a short, clear sentence in {targetLang} that demonstrates the item
   - Back: the translation in {sourceLang}
   - Base the sentence on the provided context, but simplify if needed for a learner
3. Ensure variety — do not repeat the same sentence structure across cards.

Candidates:
{candidates_json}

Return ONLY valid JSON:
[{"front": "...", "back": "...", "sourceItem": "...", "type": "vocab|grammar"}]
```

### Candidate Format Sent to LLM

```json
[
  {
    "item": "emprunter",
    "type": "word",
    "frequency": 7,
    "contextSentences": [
      "Il a decide d emprunter le chemin le plus court.",
      "Elle voulait emprunter ce livre a la bibliotheque."
    ]
  },
  {
    "item": "se rendre compte",
    "type": "expression",
    "frequency": 4,
    "contextSentences": [
      "Il finit par se rendre compte de son erreur."
    ]
  }
]
```

### Cost Estimation

1. Build all candidate batches locally (free)
2. Construct full prompt for each batch
3. Call `model.countTokens()` per prompt (free)
4. Estimate output tokens at ~40% of input (heuristic)
5. Apply Gemini pricing for USD estimate
6. If resuming: estimate only pending batches
7. Display and wait for confirmation

### Rate Limiting

- Exponential backoff with jitter between calls
- Configurable delay between batches (default: 2s)
- Retry transient errors (5xx, network) up to 3 times
- 400 errors: mark batch error, no retry
- Malformed JSON: regex fallback, then correction retry, then mark error

---

## 8. CLI Design

### Commands

```
book-cards <command> <file> [options]

Commands:
  sample <file>     First chapter preview — ~10-20 cards
  generate <file>   Full book processing

Options (both):
  --source <lang>   Source language code (required)
  --target <lang>   Target language code (required)
  --focus <mode>    vocabulary | grammar | both (default: both)
  --output <path>   Output file path (default: <bookname>-cards.csv)

Options (generate only):
  --retry-errors    Retry only previously failed batches

Global:
  --version         Show version
  --help            Show help
```

### Examples

```bash
book-cards sample mybook.epub --source en --target fr --focus vocabulary
book-cards generate mybook.epub --source en --target fr --focus both
book-cards generate mybook.epub --source en --target fr --focus both --retry-errors
```

---

## 9. Libraries

| Concern | Package | Notes |
|---------|---------|-------|
| NLP | `natural` | Tokenizers, stemmers (10+ languages), n-grams, TF-IDF |
| Stopwords | `stopword` | 60+ languages |
| Epub | `epub` | Chapter iteration, content extraction |
| HTML | `html-to-text` | Tag stripping, whitespace normalization |
| CLI | `commander` + `@commander-js/extra-typings` | Subcommands, typed options |
| LLM | `@google/generative-ai` | Gemini API, includes `countTokens()` |
| CSV | `csv-stringify` | Semicolon delimiter, quoting |
| Hashing | Node.js `crypto` | SHA-256 for epub file hashing |

### Dev Dependencies

`typescript`, `@types/node`, `tsx`

---

## 10. Error Handling

### Error Table

| Error | Response |
|-------|----------|
| File not found | Exit with message |
| Invalid epub | Exit with message |
| No chapters | Exit with message |
| Missing `GEMINI_API_KEY` | Exit with message |
| API rate limit (429) | Backoff + retry 3x, then mark error, continue |
| API server error (5xx) | Retry 3x, then mark error, continue |
| API bad request (400) | Mark error, continue |
| Malformed LLM JSON | Regex fallback → correction retry → mark error, continue |
| Empty LLM response | Retry once → mark error, continue |
| User cancels at confirmation | Exit gracefully |
| Ctrl+C | Flush state, print resume instructions, exit |
| State file corruption | Warn, offer fresh start or abort |
| Config mismatch on resume | Warn, offer overwrite or abort |
| No state for --retry-errors | Exit with message |
| Unsupported language for stopwords | Warn, proceed without filtering |

### Principles

1. **Never lose work** — checkpoint after every batch
2. **Fail fast** for config errors — before any API calls
3. **Degrade gracefully** for LLM errors — mark and continue
4. **Recoverable** — `--retry-errors` for failed batches
5. **Atomic writes** — temp file + rename for state consistency

### Progress Output

```
[LOCAL] Analyzing book... 24 chapters
[LOCAL] Found 1,847 unique tokens, 89 expressions, 134 stem groups
[LOCAL] Built 412 candidates, split into 15 batches

Processing batch 3/15...
  Done: 18 candidates selected, 42 cards generated
  Checkpoint saved
Processing batch 5/15...
  Error: API error after 3 retries — marked, continuing...

Done! 487 cards from 13/15 batches.
  2 batches had errors (use --retry-errors to recover)
  Output: mybook-cards.csv
  State: .book-cards/mybook.state.json
```
