// infra/llm/retry.ts — Generic retry with exponential backoff and jitter

import type { RetryOptions } from '../../domain/types.js';

const DEFAULT_OPTIONS: RetryOptions = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
};

/** Status codes that are transient and worth retrying. */
const TRANSIENT_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

/**
 * Determines whether an error is transient (retryable).
 * Returns `true` for 429 and 5xx errors; `false` for other 4xx errors.
 * If no status code is detectable, assumes transient (network errors etc.).
 */
function isTransientError(error: unknown): boolean {
  const statusCode = extractStatusCode(error);
  if (statusCode === null) {
    // No status code found — likely a network error, treat as transient
    return true;
  }
  if (TRANSIENT_STATUS_CODES.has(statusCode)) {
    return true;
  }
  // 4xx errors (except 429) are NOT transient — do not retry
  if (statusCode >= 400 && statusCode < 500) {
    return false;
  }
  // Any other status — assume transient
  return true;
}

/**
 * Attempts to extract an HTTP status code from an error object.
 * Checks common error properties and falls back to regex on the message.
 */
function extractStatusCode(error: unknown): number | null {
  if (error instanceof Error) {
    // Check common error properties from HTTP/API libraries
    const errAny = error as unknown as Record<string, unknown>;
    for (const prop of ['status', 'statusCode', 'code', 'httpCode']) {
      const val = errAny[prop];
      if (typeof val === 'number' && val >= 100 && val < 600) {
        return val;
      }
    }
    // Check nested response object (axios-style)
    if (
      errAny['response'] &&
      typeof errAny['response'] === 'object' &&
      errAny['response'] !== null
    ) {
      const resp = errAny['response'] as Record<string, unknown>;
      if (typeof resp['status'] === 'number') {
        return resp['status'];
      }
    }
    // Fall back to regex on the error message
    const match = error.message.match(/\b([45]\d{2})\b/);
    if (match) {
      return parseInt(match[1], 10);
    }
  }
  return null;
}

/**
 * Executes `fn` with retry logic using exponential backoff and jitter.
 *
 * - Retries on transient errors (429, 5xx, network errors)
 * - Does NOT retry on 4xx errors (except 429) — throws immediately
 * - Adds jitter to avoid thundering herd: delay * (0.5 + Math.random())
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options?: Partial<RetryOptions>,
): Promise<T> {
  const { maxRetries, baseDelayMs, maxDelayMs } = {
    ...DEFAULT_OPTIONS,
    ...options,
  };

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: unknown) {
      lastError = error;

      // If we've exhausted all retries, throw
      if (attempt === maxRetries) {
        break;
      }

      // Non-transient errors (4xx except 429) — throw immediately
      if (!isTransientError(error)) {
        throw error;
      }

      // Calculate delay with exponential backoff: min(base * 2^attempt, max)
      const exponentialDelay = Math.min(
        baseDelayMs * Math.pow(2, attempt),
        maxDelayMs,
      );

      // Add jitter: multiply by (0.5 + Math.random()) to spread retries
      const jitteredDelay = Math.round(
        exponentialDelay * (0.5 + Math.random()),
      );

      console.log(
        `Retrying (attempt ${attempt + 1}/${maxRetries}) after ${jitteredDelay}ms...`,
      );

      await sleep(jitteredDelay);
    }
  }

  throw lastError;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
