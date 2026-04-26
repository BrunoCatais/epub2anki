// infra/llm/client.ts — AWS Bedrock client wrapper (Converse API)

import {
  BedrockRuntimeClient,
  ConverseCommand,
} from '@aws-sdk/client-bedrock-runtime';
import type { LLMClient } from '../../domain/types.js';
import { withRetry } from './retry.js';

const DEFAULT_MODEL = 'amazon.nova-micro-v1:0';

/**
 * Creates an LLM client wrapping the AWS Bedrock Converse API.
 *
 * Authentication uses the default AWS SDK credential chain
 * (env vars `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`).
 *
 * @param _apiKey    - Unused (kept for interface compatibility). AWS credentials come from env/chain.
 * @param modelName  - Bedrock model ID. Defaults to `BEDROCK_MODEL_ID` env var, then `amazon.nova-micro-v1:0`.
 * @returns An object implementing the `LLMClient` interface.
 */
export function createLLMClient(
  _apiKey?: string,
  modelName?: string,
): LLMClient {
  const region = process.env.AWS_REGION ?? 'us-east-1';

  const resolvedModel =
    modelName ?? process.env.BEDROCK_MODEL_ID ?? DEFAULT_MODEL;
  const client = new BedrockRuntimeClient({ region });

  return {
    /**
     * Generates text from the given prompt using Bedrock Converse API.
     * Wrapped with exponential-backoff retry for transient errors.
     */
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
            maxTokens: 8192,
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

    /**
     * Estimates token count using a character-based heuristic (~4 chars/token).
     * Bedrock does not expose a free countTokens endpoint like Gemini.
     * This is sufficient for cost estimation and token logging.
     */
    async countTokens(text: string): Promise<number> {
      return Math.ceil(text.length / 4);
    },
  };
}
