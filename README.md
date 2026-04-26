# book-cards

CLI that turns epub books into Anki flashcard decks for language learning.

Uses a hybrid pipeline: **local NLP** extracts and ranks vocabulary, expressions, and grammar patterns from the book, then an **LLM** (AWS Bedrock / Claude) filters out easy items and generates sentence-pair cards targeting B2–C1 level. The local analysis saves ~70–80% on API costs vs. sending raw text to the model.

Output is a semicolon-delimited CSV ready to import into Anki.

## Setup

Requires Node.js 18+ and AWS credentials configured for Bedrock access.

```bash
npm install
cp .env.example .env
# Edit .env with your BEDROCK_MODEL_ID (optional — defaults to Claude Sonnet)
```

## Usage

```bash
# Preview with first chapter (~10-20 cards)
book-cards sample mybook.epub --book-lang it --translation-lang pt --focus both

# Full book — shows cost estimate, then processes with checkpointing
book-cards generate mybook.epub --book-lang it --translation-lang pt --focus both

# Retry only failed batches from a previous run
book-cards generate mybook.epub --book-lang it --translation-lang pt --retry-errors
```

### Focus modes

| Mode | What it targets |
|------|----------------|
| `vocabulary` | Words and multi-word expressions |
| `grammar` | Conjugation patterns, subjunctive triggers, pronoun placement |
| `both` | Balanced mix of both |

## Example output (Italian → Portuguese)

```
front;back
"Per un pelo non cadde dalla scala.";"Por um triz não caiu da escada."
"L'aria si fece greve di sospetti.";"O ar ficou carregado de suspeitas."
"Diamocela a gambe prima che sia troppo tardi!";"Vamos embora correndo antes que seja tarde demais!"
```

## How it works

1. **Parse** — extracts chapters from the epub as plaintext
2. **Analyze** — tokenizes text, removes stopwords, detects expressions via PMI-scored n-grams, groups stem variants, identifies proper nouns to exclude
3. **Rank** — scores candidates by frequency, context richness, and positional variety; caps list based on book size
4. **Batch** — splits candidates into batches with token-budget awareness
5. **Generate** — sends each batch to the LLM; enforces repetition limits and near-duplicate removal across batches
6. **Checkpoint** — saves progress after every batch; SIGINT-safe; re-run the same command to resume

## Tech stack

- TypeScript / Node.js
- AWS Bedrock (Claude) — LLM generation
- `natural` — tokenization, stemming, n-grams, sentence splitting
- `stopword` — stopword lists for 60+ languages
- `epub2` + `html-to-text` — epub parsing
- `commander` — CLI
- `csv-stringify` — output formatting
