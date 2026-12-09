import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler, { agentRateLimiter } from '../api/agent';
import {
  clearWorkflowCache,
  runEngineWorkflow,
  runRevisionWorkflow,
} from '../src/engine/orchestrator';
import { SAMPLE_EVENTS } from '../src/engine/prompts';
import {
  AllProvidersFailedError,
  callAgentJson,
  clearLlmCache,
} from '../src/engine/serverClient';
import { MastermindOutputSchema } from '../src/lib/validators';

function makeMockRes(): {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
  res: {
    status: (code: number) => {
      setHeader: (n: string, v: string) => void;
      json: (p: unknown) => void;
    };
    setHeader: (n: string, v: string) => void;
    json: (p: unknown) => void;
  };
} {
  const state = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: null as unknown,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    setHeader(name: string, val: string) {
      state.headers[name] = val;
    },
    json(payload: unknown) {
      state.body = payload;
    },
  };
  return {
    get statusCode() {
      return state.statusCode;
    },
    get headers() {
      return state.headers;
    },
    get body() {
      return state.body;
    },
    res,
  };
}

describe('API route, client retries, provider fallback, and orchestrator', () => {
  beforeEach(() => {
    clearLlmCache();
    clearWorkflowCache();
    agentRateLimiter.reset();
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('handles GET, 405, 400 validation, 503 missing key, and 429 rate limits on /api/agent', async () => {
    const getRes = makeMockRes();
    await handler({ method: 'GET' }, getRes.res);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body).toEqual({
      configured: false,
      defaultProvider: null,
      providers: { gemini: false, openai: false },
    });

    const putRes = makeMockRes();
    await handler({ method: 'PUT' }, putRes.res);
    expect(putRes.statusCode).toBe(405);

    const badRes = makeMockRes();
    await handler({ method: 'POST', body: { provider: 'gemini' } }, badRes.res);
    expect(badRes.statusCode).toBe(400);

    const noKeyRes = makeMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '1.2.3.4' },
        body: { provider: 'gemini', systemPrompt: 's', userPrompt: 'u' },
      },
      noKeyRes.res
    );
    expect(noKeyRes.statusCode).toBe(503);

    // Exhaust rate limit (30 allowed per minute)
    for (let i = 0; i < 30; i++) {
      const r = makeMockRes();
      await handler(
        {
          method: 'POST',
          headers: { 'x-forwarded-for': '9.9.9.9' },
          body: { provider: 'gemini', systemPrompt: 's', userPrompt: 'u' },
        },
        r.res
      );
      expect(r.statusCode).toBe(503);
    }
    const limitedRes = makeMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '9.9.9.9' },
        body: { provider: 'gemini', systemPrompt: 's', userPrompt: 'u' },
      },
      limitedRes.res
    );
    expect(limitedRes.statusCode).toBe(429);
    expect(limitedRes.headers['Retry-After']).toBeDefined();

    // Test configured Gemini and OpenAI 200 paths in api/agent.ts
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.OPENAI_API_KEY = 'test-openai-key';
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            choices: [{ message: { content: '{"ok":true}' } }],
          }),
        })
    );

    const geminiOk = makeMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '2.2.2.2' },
        body: JSON.stringify({
          provider: 'gemini',
          systemPrompt: 's',
          userPrompt: 'u',
        }),
      },
      geminiOk.res
    );
    expect(geminiOk.statusCode).toBe(200);
    expect(geminiOk.body).toEqual({ text: '{"ok":true}' });

    const openaiOk = makeMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '3.3.3.3' },
        body: { provider: 'openai', systemPrompt: 's', userPrompt: 'u' },
      },
      openaiOk.res
    );
    expect(openaiOk.statusCode).toBe(200);
    expect(openaiOk.body).toEqual({ text: '{"ok":true}' });
  });

  it('retries once on malformed JSON and caches valid Zod response', async () => {
    const validMastermind = {
      steps: [
        { id: 'schedule', instruction: 'S', rules: ['r1'] },
        { id: 'budget', instruction: 'B', rules: ['r2'] },
        { id: 'checklist', instruction: 'C', rules: ['r3'] },
      ],
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ text: 'not valid json {' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ text: JSON.stringify(validMastermind) }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const cfg = {
      mode: 'server_live' as const,
      provider: 'gemini' as const,
      model: 'gemini-2.5-flash',
      simulateMaxRoundsHit: false,
    };

    const first = await callAgentJson(cfg, 'sys', 'usr', MastermindOutputSchema);
    expect(first.steps).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Second identical call hits TTL cache
    const second = await callAgentJson(cfg, 'sys', 'usr', MastermindOutputSchema);
    expect(second.steps).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back from Gemini to OpenAI on API failure and throws AllProvidersFailedError if both fail', async () => {
    const validMastermind = {
      steps: [{ id: 'schedule', instruction: 'S', rules: ['r1'] }],
    };

    const fetchMock = vi
      .fn()
      // Primary Gemini fails 3 attempts (initial + 2 retries)
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: 'boom' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: 'boom' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: 'boom' }),
      })
      // Backup OpenAI succeeds
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ text: JSON.stringify(validMastermind) }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const fallbacks: string[] = [];
    const res = await callAgentJson(
      {
        mode: 'server_live',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        simulateMaxRoundsHit: false,
      },
      'sys',
      'usr-fallback',
      MastermindOutputSchema,
      {
        onProviderFallback: (from, to) => fallbacks.push(`${from}->${to}`),
      }
    );

    expect(fallbacks).toEqual(['gemini->openai']);
    expect(res.steps[0].id).toBe('schedule');

    // Both providers fail -> AllProvidersFailedError
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError'))
    );
    await expect(
      callAgentJson(
        {
          mode: 'server_live',
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          simulateMaxRoundsHit: false,
        },
        'sys',
        'usr-all-fail',
        MastermindOutputSchema
      )
    ).rejects.toBeInstanceOf(AllProvidersFailedError);
  });

  it('orchestrator falls back to offline backup when server providers fail and runs parallel revision re-checks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ error: 'No keys' }),
      })
    );

    const input = SAMPLE_EVENTS[0].input;
    const result = await runEngineWorkflow(
      input,
      {
        mode: 'server_live',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        simulateMaxRoundsHit: false,
      },
      {
        onEvent: () => {},
        onStepsProgress: () => {},
        onMistakesChange: () => {},
        onApprovedPartial: () => {},
      }
    );

    expect(result.usedBackupFallback).toBe(true);
    expect(result.health.score).toBe(100);

    // Cache hit returns identical object immediately
    const cached = await runEngineWorkflow(
      input,
      {
        mode: 'server_live',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        simulateMaxRoundsHit: false,
      },
      {
        onEvent: () => {},
        onStepsProgress: () => {},
        onMistakesChange: () => {},
        onApprovedPartial: () => {},
      }
    );
    expect(cached.health.score).toBe(100);

    // Parallel revision re-check in demo_backup mode
    const revEvents: string[] = [];
    const revised = await runRevisionWorkflow(
      {
        input,
        config: {
          mode: 'demo_backup',
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          simulateMaxRoundsHit: false,
        },
        plan: result.plan,
        currentApproved: result.approved,
        currentMistakes: result.mistakes,
        currentFlagged: result.flaggedSteps,
        stepId: 'schedule',
        comment: 'Start 15 mins later',
      },
      {
        onEvent: (e) => revEvents.push(`${e.step}:${e.status}`),
        onStepsProgress: () => {},
        onMistakesChange: () => {},
        onApprovedPartial: () => {},
      }
    );
    expect(revised.health.score).toBe(100);
    expect(revEvents).toContain('budget:passed');
    expect(revEvents).toContain('checklist:passed');
  });
});
