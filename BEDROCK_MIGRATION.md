# Bedrock Migration Design

> Migrate from Google Gemini (`@google/generative-ai`) to AWS Bedrock (`@aws-sdk/client-bedrock-runtime`).

---

## 1. SDK

**Install:** `@aws-sdk/client-bedrock-runtime`

**Remove:** `@google/generative-ai`

```bash
npm install @aws-sdk/client-bedrock-runtime
npm uninstall @google/generative-ai
```

The AWS SDK v3 is modular — only the bedrock-runtime package is needed. It includes both `ConverseCommand` (text generation) and `CountTokensCommand` (token counting).

---

## 2. Authentication

The AWS SDK automatically resolves credentials from the standard chain:

1. Environment variables: `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` (+ optional `AWS_SESSION_TOKEN`)
2. Shared credentials file (`~/.aws/credentials`) with `AWS_PROFILE`
3. IAM instance roles (EC2/ECS/Lambda)

**Recommendation:** Use environment variables for simplicity, matching the current `.env` pattern. The region must also be specified.

**IAM permissions required:**
- `bedrock:InvokeModel` — for `ConverseCommand`
- `bedrock:CountTokens` — for `CountTokensCommand` (used in cost estimation)

---

## 3. Environment Variables

### New `.env.example`

```env
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=your_access_key_here
AWS_SECRET_ACCESS_KEY=your_secret_key_here
BEDROCK_MODEL=us.anthropic.claude-3-5-haiku-20241022-v1:0
```

### Changes

| Old | New | Notes |
|-----|-----|-------|
| `GEMINI_API_KEY` | `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` | Standard AWS credential env vars |
| `GEMINI_MODEL` | `BEDROCK_MODEL` | Bedrock model ID format |
| *(none)* | `AWS_REGION` | Required for Bedrock client |

---

## 4. Model Selection

**Recommended:** `us.anthropic.claude-3-5-haiku-20241022-v1:0` (Claude 3.5 Haiku via cross-region inference)

| Property | Value |
|----------|-------|
| Input pricing | $0.80 / 1M tokens |
| Output pricing | $4.00 / 1M tokens |
| Context window | 200K tokens |
| Max output | 8,192 tokens |
| Strengths | Fast, cost-effective, good at structured output |

The `us.` prefix enables cross-region inference for better availability. Without it: `anthropic.claude-3-5-haiku-20241022-v1:0`.

**Alternative if cost is critical:** `amazon.nova-lite-v1:0` — cheaper but less capable at structured JSON generation. Claude 3.5 Haiku is the better fit for this use case (structured JSON card generation from language prompts).

---

## 5. Client Implementation

Replace `src/infra/llm/client.ts`. The `LLMClient` interface stays unchanged.

### Pseudocode

```typescript
import {
  BedrockRuntimeClient,
  ConverseCommand,
  CountTokensCommand,
} from '@aws-sdk/client-bedrock-runtime';
import type { LLMClient } from '../../domain/types.js';
import { withRetry } from './retry.js';

const DEFAULT_MODEL = 'us.anthropic.claude-3-5-haiku-20241022-v1:0';

export function createLLMClient(modelId?: string): LLMClient {
  const region = process.env.AWS_REGION;
  if (!region) {
    throw new Error('AWS_REGION environment variable is not set');
  }

  const resolvedModel = modelId ?? process.env.BEDROCK_MODEL ?? DEFAULT_MODEL;
  const client = new BedrockRuntimeClient({ region });

  return {
    async generate(prompt: string): Promise<string> {
      return withRetry(async () => {
        const command = new ConverseCommand({
          modelId: resolvedModel,
          messages: [
            {
              role: 'user',
              content: [{ text: prompt }],
            },
          ],
          inferenceConfig: {
            maxTokens: 4096,
            temperature: 0.7,
          },
        });

        const response = await client.send(command);
        const text = response.output?.message?.content?.[0]?.text;
        if (!text) {
          throw new Error('LLM returned an empty response');
        }
        return text;
      });
    },

    async countTokens(text: string): Promise<number> {
      const command = new CountTokensCommand({
        modelId: resolvedModel,
        input: {
          converse: {
            messages: [
              {
                role: 'user',
                content: [{ text }],
              },
            ],
          },
        },
      });

      const response = await client.send(command);
      return response.inputTokens ?? 0;
    },
  };
}
```

### Key Differences from Gemini

| Concern | Gemini | Bedrock |
|---------|--------|---------|
| API style | `model.generateContent(prompt)` | `ConverseCommand` with messages array |
| Prompt format | Plain string | Messages array with role + content blocks |
| Response extraction | `result.response.text()` | `response.output.message.content[0].text` |
| Token counting | `model.countTokens(text)` — free | `CountTokensCommand` — free API call |
| Auth | API key string | AWS credentials (key pair + region) |

---

## 6. Token Counting Approach

Bedrock provides two mechanisms:

### A. Pre-request counting via `CountTokensCommand` (recommended for cost estimation)

Used by `cost-estimator.ts` to estimate costs before processing. This maps directly to the current `countTokens()` method on `LLMClient`.

- **Cost:** Free (no inference charge)
- **IAM:** Requires `bedrock:CountTokens` permission
- **Accuracy:** Exact count using the model's tokenizer

### B. Post-request usage from Converse response

Every `ConverseCommand` response includes:

```json
{
  "usage": {
    "inputTokens": 125,
    "outputTokens": 60,
    "totalTokens": 185
  }
}
```

This is useful for logging actual usage (as done in `sample.ts` lines 84-87) but doesn't replace pre-request counting for cost estimation.

**No changes needed to the `LLMClient` interface** — `countTokens()` maps cleanly to `CountTokensCommand`.

---

## 7. Cost Calculation Changes

Replace `src/infra/llm/cost.ts`:

### New Pricing Map

```typescript
const MODEL_PRICING: Record<string, ModelPricing> = {
  'us.anthropic.claude-3-5-haiku-20241022-v1:0': {
    inputPerMillion: 0.80,
    outputPerMillion: 4.00,
  },
  'anthropic.claude-3-5-haiku-20241022-v1:0': {
    inputPerMillion: 0.80,
    outputPerMillion: 4.00,
  },
  'us.anthropic.claude-3-5-sonnet-20241022-v2:0': {
    inputPerMillion: 3.00,
    outputPerMillion: 15.00,
  },
  'amazon.nova-lite-v1:0': {
    inputPerMillion: 0.06,
    outputPerMillion: 0.24,
  },
  'amazon.nova-micro-v1:0': {
    inputPerMillion: 0.035,
    outputPerMillion: 0.14,
  },
};

const DEFAULT_MODEL = 'us.anthropic.claude-3-5-haiku-20241022-v1:0';
```

### Changes to `getPricingForModel()`

- Read from `BEDROCK_MODEL` instead of `GEMINI_MODEL`
- Default to Claude 3.5 Haiku instead of Gemini Flash

The `calculateCost()` and `countPromptTokens()` functions remain structurally identical.

---

## 8. Retry Compatibility

The existing `retry.ts` is **already compatible** with AWS SDK errors:

- AWS SDK v3 errors expose `$metadata.httpStatusCode` and also set properties that the current `extractStatusCode()` can detect
- Throttling errors (429) → retried ✓
- Service errors (5xx) → retried ✓  
- Validation errors (4xx) → fail fast ✓

One minor improvement to consider: AWS SDK errors have a `name` property (e.g., `ThrottlingException`, `ServiceUnavailableException`) that could be checked for more precise retry logic, but the current status-code-based approach works fine.

---

## 9. Files to Change

| File | Change | Scope |
|------|--------|-------|
| `package.json` | Add `@aws-sdk/client-bedrock-runtime`, remove `@google/generative-ai` | Dependency swap |
| `src/infra/llm/client.ts` | Full rewrite — Bedrock client with Converse API | Core change |
| `src/infra/llm/cost.ts` | Replace pricing map and env var reference | Pricing update |
| `.env.example` | Replace Gemini vars with AWS vars | Config |
| `.env` | Update with real AWS credentials | Config |
| `ARCHITECTURE.md` | Update LLM references from Gemini to Bedrock | Documentation |

### Files that need NO changes

| File | Why |
|------|-----|
| `src/domain/types.ts` | `LLMClient` interface unchanged |
| `src/application/generate.ts` | Calls `createLLMClient()` — same signature |
| `src/application/sample.ts` | Calls `createLLMClient()` — same signature |
| `src/application/cost-estimator.ts` | Uses `LLMClient` + `calculateCost()` — same API |
| `src/infra/llm/prompts.ts` | Prompt templates are model-agnostic |
| `src/infra/llm/retry.ts` | Status-code-based retry works with AWS errors |
| `src/infra/state/*` | No LLM dependency |
| `src/infra/output/*` | No LLM dependency |

---

## 10. Gotchas

1. **Converse API uses messages, not raw strings.** The current Gemini client passes a plain string to `generateContent()`. Bedrock's Converse API requires a messages array with `role` and `content` blocks. The prompt must be wrapped in `{ role: 'user', content: [{ text: prompt }] }`.

2. **`maxTokens` is required.** Gemini infers a default; Bedrock's Converse API requires an explicit `maxTokens` in `inferenceConfig`. Set to 4096 (sufficient for batch card generation).

3. **`CountTokensCommand` counts the full Converse message format.** When counting tokens for cost estimation, the text must be wrapped in the same message structure that `ConverseCommand` uses. A plain string won't work.

4. **Cross-region model IDs.** Using `us.anthropic.claude-3-5-haiku-20241022-v1:0` (with `us.` prefix) enables cross-region inference profiles for better availability. The model must be enabled in the AWS console under Bedrock → Model access before use.

5. **Model access must be requested.** Unlike Gemini which only needs an API key, Bedrock requires explicitly enabling model access in the AWS console (Bedrock → Model access → Request access for Anthropic Claude models). This is a one-time setup.

6. **Cost increase.** Claude 3.5 Haiku ($0.80/$4.00 per 1M tokens) is more expensive than Gemini 2.0 Flash ($0.10/$0.40). For a typical book processing run, this means roughly 8× higher cost. The existing cost estimation flow will surface this to the user before processing begins.

7. **Output token ratio may differ.** The current heuristic estimates output at 40% of input tokens. Claude models may produce different ratios. Monitor actual usage via the Converse response `usage` field and adjust the 0.4 multiplier in `cost-estimator.ts` if needed.

8. **AWS credential rotation.** Unlike a static API key, AWS credentials may have session tokens with expiration. If using temporary credentials (STS), ensure `AWS_SESSION_TOKEN` is set.

---

## 11. Migration Sequence

```mermaid
flowchart TD
    A[Install @aws-sdk/client-bedrock-runtime] --> B[Remove @google/generative-ai]
    B --> C[Rewrite src/infra/llm/client.ts]
    C --> D[Update src/infra/llm/cost.ts pricing]
    D --> E[Update .env.example and .env]
    E --> F[Enable model access in AWS console]
    F --> G[Test with sample command]
    G --> H[Update ARCHITECTURE.md]
```

Steps:
1. Swap npm dependencies
2. Rewrite `client.ts` with `BedrockRuntimeClient` + `ConverseCommand` + `CountTokensCommand`
3. Update `cost.ts` with Bedrock model pricing and `BEDROCK_MODEL` env var
4. Update `.env.example` and `.env` with AWS credentials
5. Enable Claude model access in AWS Bedrock console
6. Test: `npm run dev -- sample mybook.epub --source en --target fr`
7. Update `ARCHITECTURE.md` references
