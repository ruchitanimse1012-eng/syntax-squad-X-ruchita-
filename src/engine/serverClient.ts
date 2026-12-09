import type { z } from 'zod';
import { buildCacheKey, TtlCache } from '../lib/cache';
import {
  AllProvidersFailedError,
  ProviderError,
  TimeoutError,
  toErrorMessage,
} from '../lib/errors';
import type { EngineConfig } from './types';

export { AllProvidersFailedError };

const REQUEST_TIMEOUT_MS = 30000;
const MAX_API_RETRIES = 2; // 2 retries = 3 total attempts per provider
const MAX_JSON_RETRIES = 1; // 1 retry on invalid JSON / Zod schema mismatch
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

const llmResponseCache = new TtlCache<unknown>();

/** Clears the in-memory LLM response cache. */
export function clearLlmCache(): void {
  llmResponseCache.clear();
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

async function fetchServerCompletion(
  provider: 'gemini' | 'openai',
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxOutputTokens: number,
  outerSignal?: AbortSignal
): Promise<string> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_API_RETRIES; attempt++) {
    if (outerSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);

    const onOuterAbort = () => timeoutController.abort();
    outerSignal?.addEventListener('abort', onOuterAbort, { once: true });

    try {
      const response = await fetch('/api/agent', {
        method: 'POST',
        signal: timeoutController.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          model,
          systemPrompt,
          userPrompt,
          maxOutputTokens,
        }),
      });

      if (!response.ok) {
        let detail = '';
        try {
          const errJson = (await response.json()) as { error?: string };
          detail = errJson?.error || '';
        } catch {
          detail = await response.text();
        }
        throw new ProviderError(
          provider,
          detail || `${provider} request failed with status ${response.status}.`,
          response.status
        );
      }

      const payload = (await response.json()) as {
        text?: string;
        error?: string;
      };
      if (!payload?.text) {
        throw new ProviderError(
          provider,
          payload?.error || `${provider} returned an empty response.`
        );
      }
      return payload.text;
    } catch (err) {
      if (outerSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      lastError = isTimeout
        ? new TimeoutError(provider, REQUEST_TIMEOUT_MS)
        : err instanceof Error
          ? err
          : new ProviderError(provider, toErrorMessage(err));
    } finally {
      clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onOuterAbort);
    }
  }

  throw lastError ?? new ProviderError(provider, 'Request failed after retries.');
}

async function callSingleProviderWithZod<T>(
  provider: 'gemini' | 'openai',
  model: string,
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T>,
  maxOutputTokens: number,
  outerSignal?: AbortSignal
): Promise<T> {
  let promptToSend = userPrompt;

  for (let jsonAttempt = 0; jsonAttempt <= MAX_JSON_RETRIES; jsonAttempt++) {
    const rawText = await fetchServerCompletion(
      provider,
      model,
      systemPrompt,
      promptToSend,
      maxOutputTokens,
      outerSignal
    );

    try {
      const parsedJson: unknown = JSON.parse(extractJsonText(rawText));
      const validated = schema.safeParse(parsedJson);
      if (validated.success) {
        return validated.data;
      }

      const issueSummary = validated.error.issues
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; ');

      if (jsonAttempt < MAX_JSON_RETRIES) {
        promptToSend = `${userPrompt}\n\nIMPORTANT: Your previous JSON failed schema validation (${issueSummary}). Reply with compact valid JSON only.`;
        continue;
      }
      throw new ProviderError(
        provider,
        `Invalid JSON schema after retry: ${issueSummary}`
      );
    } catch (err) {
      const isSchemaError =
        err instanceof ProviderError && err.message.startsWith('Invalid JSON schema');
      if (jsonAttempt < MAX_JSON_RETRIES && !isSchemaError) {
        promptToSend = `${userPrompt}\n\nIMPORTANT: Your previous response was not valid JSON. Reply with compact valid JSON only.`;
        continue;
      }
      throw err instanceof Error
        ? err
        : new ProviderError(
            provider,
            `Agent returned invalid JSON after retry: ${rawText.slice(0, 120)}`
          );
    }
  }

  throw new ProviderError(provider, 'Failed to parse agent JSON output.');
}

/**
 * Calls the primary AI provider with Zod schema validation, TTL caching,
 * retry logic, and automatic fallback to the backup provider.
 */
export async function callAgentJson<T>(
  config: EngineConfig,
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T>,
  options?: {
    maxOutputTokens?: number;
    signal?: AbortSignal;
    onProviderFallback?: (from: string, to: string, reason: string) => void;
  }
): Promise<T> {
  const maxOutputTokens = options?.maxOutputTokens ?? 1000;
  const primary = config.provider;
  const backup: 'gemini' | 'openai' = primary === 'gemini' ? 'openai' : 'gemini';
  const primaryModel =
    config.model ||
    (primary === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_OPENAI_MODEL);
  const backupModel = backup === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_OPENAI_MODEL;

  const cacheKey = buildCacheKey({
    primary,
    primaryModel,
    systemPrompt,
    userPrompt,
    maxOutputTokens,
  });
  const cached = llmResponseCache.get(cacheKey);
  if (cached !== undefined) {
    const validatedCached = schema.safeParse(cached);
    if (validatedCached.success) {
      return validatedCached.data;
    }
  }

  try {
    const result = await callSingleProviderWithZod(
      primary,
      primaryModel,
      systemPrompt,
      userPrompt,
      schema,
      maxOutputTokens,
      options?.signal
    );
    llmResponseCache.set(cacheKey, result);
    return result;
  } catch (primaryErr) {
    if (options?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const reason = toErrorMessage(primaryErr, 'Primary provider error');
    options?.onProviderFallback?.(primary, backup, reason);

    try {
      const backupResult = await callSingleProviderWithZod(
        backup,
        backupModel,
        systemPrompt,
        userPrompt,
        schema,
        maxOutputTokens,
        options?.signal
      );
      llmResponseCache.set(cacheKey, backupResult);
      return backupResult;
    } catch (backupErr) {
      if (options?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const backupReason = toErrorMessage(backupErr, 'Backup provider error');
      throw new AllProvidersFailedError(
        `Primary (${primary}: ${reason}) and backup (${backup}: ${backupReason}) failed.`
      );
    }
  }
}
