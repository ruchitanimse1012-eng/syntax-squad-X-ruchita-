// Server-side AI proxy for Vercel / Node serverless deployment.
// Reads API keys strictly from server environment variables (never exposed to browser).

interface ProxyRequestBody {
  provider?: 'gemini' | 'openai';
  model?: string;
  systemPrompt?: string;
  userPrompt?: string;
}

interface IncomingReq {
  method?: string;
  body?: ProxyRequestBody | string;
}

interface ServerRes {
  status: (code: number) => ServerRes;
  json: (payload: unknown) => void;
}

export default async function handler(req: IncomingReq, res: ServerRes) {
  if (req.method === 'GET') {
    const hasGemini = Boolean(process.env.GEMINI_API_KEY);
    const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
    return res.status(200).json({
      configured: hasGemini || hasOpenAI,
      defaultProvider: hasGemini ? 'gemini' : hasOpenAI ? 'openai' : null,
      providers: { gemini: hasGemini, openai: hasOpenAI },
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body: ProxyRequestBody =
    typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});

  const provider = body.provider ?? 'gemini';
  const systemPrompt = body.systemPrompt ?? '';
  const userPrompt = body.userPrompt ?? '';

  if (!systemPrompt || !userPrompt) {
    return res.status(400).json({ error: 'Missing systemPrompt or userPrompt' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 28000);

  try {
    if (provider === 'openai') {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) {
        return res.status(503).json({
          error: 'OPENAI_API_KEY is not configured on the server.',
        });
      }

      const model = body.model || 'gpt-4o-mini';
      const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (!upstream.ok) {
        const txt = await upstream.text();
        return res.status(upstream.status).json({ error: txt.slice(0, 300) });
      }

      const data = await upstream.json();
      const text = data?.choices?.[0]?.message?.content ?? '';
      return res.status(200).json({ text });
    }

    // Default: Gemini
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
    }

    const model = body.model || 'gemini-2.5-flash';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.3,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!upstream.ok) {
      const txt = await upstream.text();
      return res.status(upstream.status).json({ error: txt.slice(0, 300) });
    }

    const data = await upstream.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    return res.status(200).json({ text });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Upstream AI request failed.';
    return res.status(502).json({ error: message });
  } finally {
    clearTimeout(timeout);
  }
}
