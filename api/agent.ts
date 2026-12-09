import { z } from 'zod';
import { SlidingWindowRateLimiter } from '../src/lib/rateLimit';

/**
 * Server-side AI proxy for Vercel / Node serverless deployment.
 * Keeps API keys strictly on the server, validates requests with Zod,
 * applies sliding-window rate limiting, and aborts upstream calls on disconnect.
 */

const UPSTREAM_TIMEOUT_MS = 28000;
const DEFAULT_MAX_OUTPUT_TOKENS = 1200;
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

const ProxyRequestSchema = z.object({
  provider: z.enum(['gemini', 'openai']).default('gemini'),
  model: z.string().trim().min(1).max(80).optional(),
  systemPrompt: z.string().trim().min(1).max(12000),
  userPrompt: z.string().trim().min(1).max(24000),
  maxOutputTokens: z
    .number()
    .int()
    .min(128)
    .max(2048)
    .default(DEFAULT_MAX_OUTPUT_TOKENS),
});

export interface IncomingReq {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  on?: (event: string, listener: () => void) => void;
}

export interface ServerRes {
  status: (code: number) => ServerRes;
  setHeader?: (name: string, value: string) => void;
  json: (payload: unknown) => void;
}

export const agentRateLimiter = new SlidingWindowRateLimiter();

function extractClientIp(req: IncomingReq): string {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].trim();
  }
  return 'local-client';
}

/** Handles GET health check and POST AI completion requests. */
export default async function handler(req: IncomingReq, res: ServerRes): Promise<void> {
  if (req.method === 'GET') {
    const hasGemini = Boolean(process.env.GEMINI_API_KEY);
    const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
    res.status(200).json({
      configured: hasGemini || hasOpenAI,
      defaultProvider: hasGemini ? 'gemini' : hasOpenAI ? 'openai' : null,
      providers: { gemini: hasGemini, openai: hasOpenAI },
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rate = agentRateLimiter.check(extractClientIp(req));
  if (!rate.allowed) {
    res.setHeader?.('Retry-After', String(rate.retryAfterSeconds));
    res.status(429).json({
      error: `Rate limit exceeded. Retry in ${rate.retryAfterSeconds}s.`,
    });
    return;
  }

  let rawBody: unknown = req.body;
  if (typeof req.body === 'string') {
    try {
      rawBody = JSON.parse(req.body);
    } catch {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
  }

  const parsed = ProxyRequestSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
      .join('; ');
    res.status(400).json({ error: `Invalid request: ${detail}` });
    return;
  }

  const { provider, model, systemPrompt, userPrompt, maxOutputTokens } = parsed.data;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  req.on?.('close', () => controller.abort());
  req.on?.('aborted', () => controller.abort());

  try {
    if (provider === 'openai') {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) {
        res.status(503).json({
          error: 'OPENAI_API_KEY is not configured on the server.',
        });
        return;
      }

      const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: model || DEFAULT_OPENAI_MODEL,
          temperature: 0.2,
          max_tokens: maxOutputTokens,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (!upstream.ok) {
        const txt = await upstream.text();
        res.status(upstream.status).json({ error: txt.slice(0, 300) });
        return;
      }

      const data = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data?.choices?.[0]?.message?.content ?? '';
      res.status(200).json({ text });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const chosenModel = model || DEFAULT_GEMINI_MODEL;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      chosenModel
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!upstream.ok) {
      const txt = await upstream.text();
      res.status(upstream.status).json({ error: txt.slice(0, 300) });
      return;
    }

    const data = (await upstream.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    res.status(200).json({ text });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream AI request failed.';
    res.status(502).json({ error: message });
  } finally {
    clearTimeout(timeout);
  }
}
