import type { z } from 'zod';
import type { EngineConfig } from './types';

const REQUEST_TIMEOUT_MS = 30000;
const MAX_API_RETRIES = 2; // 2 retries = 3 total attempts per provider
const MAX_JSON_RETRIES = 1; // 1 retry on invalid JSON / Zod schema mismatch

export class AllProvidersFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AllProvidersFailedError';
  }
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
        }),
      });

      if (!response.ok) {
        let detail = '';
        try {
          const errJson = await response.json();
          detail = errJson?.error || '';
        } catch {
          detail = await response.text();
        }
        throw new Error(
          detail || `${provider} request failed with status ${response.status}.`
        );
      }

      const payload = (await response.json()) as { text?: string; error?: string };
      if (!payload?.text) {
        throw new Error(payload?.error || `${provider} returned an empty response.`);
      }
      return payload.text;
    } catch (err) {
      if (outerSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const isTimeout =
        err instanceof DOMException && err.name === 'AbortError';
      lastError = new Error(
        isTimeout
          ? `${provider} request timed out after 30 seconds.`
          : err instanceof Error
            ? err.message
            : 'Network or server AI error.'
      );
    } finally {
      clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onOuterAbort);
    }
  }

  throw lastError ?? new Error(`${provider} request failed after retries.`);
}

async function callSingleProviderWithZod<T>(
  provider: 'gemini' | 'openai',
  model: string,
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T>,
  outerSignal?: AbortSignal
): Promise<T> {
  let promptToSend = userPrompt;

  for (let jsonAttempt = 0; jsonAttempt <= MAX_JSON_RETRIES; jsonAttempt++) {
    const rawText = await fetchServerCompletion(
      provider,
      model,
      systemPrompt,
      promptToSend,
      outerSignal
    );

    try {
      const parsedJson = JSON.parse(extractJsonText(rawText));
      const validated = schema.safeParse(parsedJson);
      if (validated.success) {
        return validated.data;
      }

      const issueSummary = validated.error.issues
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; ');

      if (jsonAttempt < MAX_JSON_RETRIES) {
        promptToSend = `${userPrompt}\n\nIMPORTANT: Your previous JSON failed schema validation (${issueSummary}). Reply with valid JSON only matching the required schema.`;
        continue;
      }
      throw new Error(`Invalid JSON schema after retry: ${issueSummary}`);
    } catch (err) {
      if (jsonAttempt < MAX_JSON_RETRIES && !(err instanceof Error && err.message.startsWith('Invalid JSON schema'))) {
        promptToSend = `${userPrompt}\n\nIMPORTANT: Your previous response was not valid JSON. Reply with valid JSON only—no prose, no markdown fences.`;
        continue;
      }
      throw new Error(
        err instanceof Error
          ? err.message
          : `Agent returned invalid JSON after retry: ${rawText.slice(0, 120)}`
      );
    }
  }

  throw new Error('Failed to parse agent JSON output.');
}

export async function callAgentJson<T>(
  config: EngineConfig,
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T>,
  options?: {
    signal?: AbortSignal;
    onProviderFallback?: (from: string, to: string, reason: string) => void;
  }
): Promise<T> {
  const primary = config.provider;
  const backup: 'gemini' | 'openai' = primary === 'gemini' ? 'openai' : 'gemini';
  const primaryModel =
    config.model || (primary === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini');
  const backupModel = backup === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini';

  try {
    return await callSingleProviderWithZod(
      primary,
      primaryModel,
      systemPrompt,
      userPrompt,
      schema,
      options?.signal
    );
  } catch (primaryErr) {
    if (options?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const reason =
      primaryErr instanceof Error ? primaryErr.message : 'Primary provider error';
    options?.onProviderFallback?.(primary, backup, reason);

    try {
      return await callSingleProviderWithZod(
        backup,
        backupModel,
        systemPrompt,
        userPrompt,
        schema,
        options?.signal
      );
    } catch (backupErr) {
      if (options?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const backupReason =
        backupErr instanceof Error ? backupErr.message : 'Backup provider error';
      throw new AllProvidersFailedError(
        `Primary (${primary}: ${reason}) and backup (${backup}: ${backupReason}) failed.`
      );
    }
  }
}
