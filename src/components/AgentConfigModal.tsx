import { useEffect } from 'react';
import { X, Cpu, ShieldCheck, Server } from 'lucide-react';
import { AGENT_PROMPTS } from '../engine/prompts';
import type { AgentRole, EngineConfig, EngineMode } from '../engine/types';

interface AgentConfigModalProps {
  open: boolean;
  config: EngineConfig;
  onClose: () => void;
  onChange: (next: EngineConfig) => void;
}

/** Modal for selecting execution mode (Demo Backup vs Server Live AI) and inspecting prompts. */
export function AgentConfigModal({
  open,
  config,
  onClose,
  onChange,
}: AgentConfigModalProps): React.JSX.Element | null {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const roles: AgentRole[] = ['mastermind', 'workhorse', 'devils_advocate'];

  const handleModeChange = (mode: EngineMode): void => {
    onChange({ ...config, mode });
  };

  const handleProviderChange = (provider: 'gemini' | 'openai'): void => {
    const model = provider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini';
    onChange({ ...config, mode: 'server_live', provider, model });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="agent-config-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-3 sm:p-4"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-stone-200 pb-4">
          <div>
            <h2 id="agent-config-title" className="text-lg font-bold text-stone-900">
              Agent Engine &amp; AI Mode
            </h2>
            <p className="mt-0.5 text-sm text-stone-600">
              Choose Offline Demo Backup or Server Live AI (keys stay on the server).
            </p>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="rounded-lg border border-stone-200 bg-stone-50 p-2 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Selection */}
        <div className="mt-5 space-y-4">
          <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500">
            Execution Mode
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => handleModeChange('demo_backup')}
              className={`rounded-xl border p-4 text-left transition ${
                config.mode === 'demo_backup'
                  ? 'border-2 border-orange-600 bg-orange-50/50'
                  : 'border-stone-200 bg-stone-50 hover:border-stone-300'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <Cpu
                  className={`h-4 w-4 ${
                    config.mode === 'demo_backup' ? 'text-orange-600' : 'text-stone-500'
                  }`}
                />
                Demo Mode (Offline Backup)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">
                Deterministic sample engine for zero-internet demos and high-reliability
                fallback. Clearly labeled as sample output.
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleModeChange('server_live')}
              className={`rounded-xl border p-4 text-left transition ${
                config.mode === 'server_live'
                  ? 'border-2 border-orange-600 bg-orange-50/50'
                  : 'border-stone-200 bg-stone-50 hover:border-stone-300'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <Server
                  className={`h-4 w-4 ${
                    config.mode === 'server_live' ? 'text-orange-600' : 'text-stone-500'
                  }`}
                />
                Server Live AI (/api/agent)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">
                Calls the server endpoint using{' '}
                <code className="font-mono">GEMINI_API_KEY</code> or{' '}
                <code className="font-mono">OPENAI_API_KEY</code> stored on the server.
              </p>
            </button>
          </div>

          {config.mode === 'demo_backup' ? (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-sm">
              <input
                type="checkbox"
                checked={config.simulateMaxRoundsHit}
                onChange={(e) =>
                  onChange({ ...config, simulateMaxRoundsHit: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded border-stone-300 accent-orange-600"
              />
              <div>
                <span className="font-semibold text-stone-900">
                  Simulate 3-round rework cap (on Budget step)
                </span>
                <p className="mt-1 text-xs leading-relaxed text-stone-600">
                  Demonstrates Devil&apos;s Advocate failing 3 rounds and flagging the
                  step as &quot;needs human attention&quot;.
                </p>
              </div>
            </label>
          ) : (
            <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-stone-700">
                <ShieldCheck className="h-4 w-4 shrink-0 text-orange-600" />
                <span>
                  API keys stay strictly on the server via environment variables—never
                  in browser code.
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-700">
                    Server Provider
                  </label>
                  <select
                    value={config.provider}
                    onChange={(e) =>
                      handleProviderChange(e.target.value as 'gemini' | 'openai')
                    }
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-900 focus:border-orange-600 focus:outline-none"
                  >
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-700">
                    Model ID
                  </label>
                  <input
                    type="text"
                    value={config.model}
                    onChange={(e) => onChange({ ...config, model: e.target.value })}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs text-stone-900 focus:border-orange-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Agent Prompts Reference */}
        <div className="mt-6 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
            Agent Prompts &amp; Output Schemas
          </h3>
          {roles.map((role) => {
            const spec = AGENT_PROMPTS[role];
            return (
              <div
                key={role}
                className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-stone-900">{spec.name}</span>
                  <span className="font-mono text-xs text-orange-700">
                    {spec.outputSchema}
                  </span>
                </div>
                <pre className="mt-2.5 overflow-x-auto whitespace-pre-wrap rounded-lg border border-stone-200 bg-white p-3 font-mono text-xs leading-relaxed text-stone-700">
                  {spec.systemPrompt}
                </pre>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-orange-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
export default AgentConfigModal;
