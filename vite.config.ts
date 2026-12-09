import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Local Vite dev-server middleware forwarding /api/agent to api/agent.ts
 * so server environment keys remain strictly out of browser bundles.
 */
function localAgentProxyPlugin(): Plugin {
  return {
    name: 'local-agent-proxy',
    configureServer(server) {
      server.middlewares.use('/api/agent', async (req, res) => {
        if (req.method !== 'GET' && req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }

        const env = loadEnv(server.config.mode, process.cwd(), '');
        process.env.GEMINI_API_KEY =
          process.env.GEMINI_API_KEY || env.GEMINI_API_KEY || '';
        process.env.OPENAI_API_KEY =
          process.env.OPENAI_API_KEY || env.OPENAI_API_KEY || '';

        const resAdapter = {
          status(code: number) {
            res.statusCode = code;
            res.setHeader('Content-Type', 'application/json');
            return this;
          },
          setHeader(name: string, value: string) {
            res.setHeader(name, value);
          },
          json(payload: unknown) {
            res.end(JSON.stringify(payload));
          },
        };

        if (req.method === 'GET') {
          const { default: handler } = await import('./api/agent.ts');
          await handler({ method: 'GET', headers: req.headers }, resAdapter);
          return;
        }

        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', async () => {
          try {
            const body = JSON.parse(
              Buffer.concat(chunks).toString('utf8') || '{}'
            ) as unknown;
            const { default: handler } = await import('./api/agent.ts');
            await handler(
              {
                method: req.method,
                headers: req.headers,
                body,
                on: (ev: string, fn: () => void) => {
                  req.on(ev, fn);
                },
              },
              resAdapter
            );
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'Local proxy error',
              })
            );
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localAgentProxyPlugin()],
});
