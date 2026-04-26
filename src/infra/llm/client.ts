// infra/llm/client.ts — Gemini API client wrapper

import { GoogleGenerativeAI } from '@google/generative-ai';
import type { LLMClient } from '../../domain/types.js';
import { withRetry } from './retry.js';

const DEFAULT_MODEL = 'gemini-2.0-flash';

/**
 * Creates an LLM client wrapping the Google Gemini API.
 *
 * @param apiKey   - Gemini API key. Defaults to `process.env.GEMINI_API_KEY`.
 * @param modelName - Model to use. Defaults to `process.env.GEMINI_MODEL`, then `gemini-2.0-flash`.
 * @returns An object implementing the `LLMClient` interface.
 */
export function createLLMClient(
  apiKey?: string,
  modelName?: string,
): LLMClient {
  const key = apiKey ?? process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error('GEMINI_API_KEY environment variable is not set');
  }

  const resolvedModel = modelName ?? process.env.GEMINI_MODEL ?? DEFAULT_MODEL;
  const genAI = new GoogleGenerativeAI(key);
  const model = genAI.getGenerativeModel({ model: resolvedModel });

  return {
    /**
     * Generates text from the given prompt using Gemini.
     * Wrapped with exponential-backoff retry for transient errors.
     */
    async generate(prompt: string): Promise<string> {
      return withRetry(async () => {
        const result = await model.generateContent(prompt);
        const text = result.response.text();
        if (!text) {
          throw new Error('LLM returned an empty response');
        }
        return text;
      });
    },

    /**
     * Counts tokens for the given text using Gemini's tokenizer.
     * This is a free operation — no generation cost.
     */
    async countTokens(text: string): Promise<number> {
      const result = await model.countTokens(text);
      return result.totalTokens;
    },
  };
}
