# book-cards

> Anki deck generator from epub books for language learning

## Overview

A TypeScript CLI tool that reads an epub book, extracts vocabulary and grammar patterns using local NLP, then uses Google Gemini to select the most useful items and generate Anki-importable CSV flashcards for language practice.

## Card Format

| Side  | Content                                                    |
|-------|------------------------------------------------------------|
| Front | Short sentence in the **target language** (being learned)  |
| Back  | Short sentence in the **source language** (user's native)  |

Sentences are based on actual book content, slightly adapted by the LLM for clarity and simplicity.

## Focus Modes

- **`vocabulary`** — Cards highlight words and expressions from the book. Includes individual words and multi-word expressions/phrases.
- **`grammar`** — Cards highlight conjugation patterns and grammatical structures, balanced across different patterns.
- **`both`** — A balanced mix of vocabulary and grammar cards in a single deck.

## Repetition Policy

A word or expression can appear in up to **2–3 cards**, each with a different example sentence.

## Workflow

### 1. Sample

```bash
book-cards sample mybook.epub --source en --target fr --focus vocabulary
```

- Processes the first chapter only
- Generates ~10–20 preview cards
- Outputs a sample CSV for quality review
- No cost estimation, no state file

### 2. Review

User reviews the sample CSV to check quality, sentence style, and relevance before committing to a full run.

### 3. Generate

```bash
book-cards generate mybook.epub --source en --target fr --focus vocabulary
```

- Shows estimated LLM cost and asks for confirmation
- Processes the entire book
- Checkpoints progress after every batch — resumable on interrupt or failure
- Outputs a single CSV file, ready to import into Anki

### 4. Resume (automatic)

If interrupted or crashed, re-running the same `generate` command detects existing progress and offers to resume from where it left off.

### 5. Retry errors

```bash
book-cards generate mybook.epub --source en --target fr --focus vocabulary --retry-errors
```

Re-processes only the batches that failed, merges results, and regenerates the CSV.

## Hybrid Pipeline

The tool uses a **hybrid local + LLM approach** to minimize API costs:

1. **Local NLP** (free) — tokenization, frequency analysis, stopword filtering, expression detection, stem grouping, sentence extraction, candidate building
2. **LLM** (paid) — selects the most useful candidates, translates, and generates learner-friendly sentence pairs

This reduces LLM token usage by ~70–80% compared to sending raw book text.

## Tech Stack

- **Language:** TypeScript (Node.js)
- **LLM:** Google Gemini API (AI Studio API key via `GEMINI_API_KEY` env var)
- **NLP:** `natural` (tokenization, stemming, n-grams) + `stopword` (60+ languages)
- **Epub:** `epub` + `html-to-text`
- **CLI:** `commander` with `@commander-js/extra-typings`
- **CSV:** `csv-stringify` (semicolon-delimited)

## Key Behaviors

- **Vocabulary selection** prioritizes words the learner is unlikely to already know — not just the most frequent
- **Grammar cards** are balanced across different conjugation patterns and structures
- **Cost estimation** is shown before full-book processing, with user confirmation required
- **Checkpoint/resume** — progress saved after every batch; never lose completed work
- **Error isolation** — failed batches are marked and skipped; retryable via `--retry-errors`
- **No difficulty levels** for now — all cards in a single flat deck
- **Languages** specified explicitly by the user (source + target); no auto-detection
- **The epub may or may not be written in the target language**

## Output

A single semicolon-delimited CSV file per run:

```
front;back
"Il a décidé d'emprunter le chemin le plus court.";"He decided to take the shortest path."
"Elle finit par se rendre compte de son erreur.";"She eventually realized her mistake."
```
