import { memo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  MessagesSquare,
  ShieldCheck,
} from 'lucide-react';
import type { EngineEvent, MistakeLogEntry } from '../../engine/types';

interface MistakesSidebarProps {
  mistakes: MistakeLogEntry[];
  events: EngineEvent[];
}

/** Collapsible Mistakes Caught and Agent Debate side panels. */
export const MistakesSidebar = memo(function MistakesSidebar({
  mistakes,
  events,
}: MistakesSidebarProps) {
  const [mistakesPanelOpen, setMistakesPanelOpen] = useState(true);
  const [debatePanelOpen, setDebatePanelOpen] = useState(false);
  const [expandedMistakes, setExpandedMistakes] = useState<Record<string, boolean>>({});

  const fixedCount = mistakes.filter((m) => m.status === 'fixed').length;
  const attentionCount = mistakes.filter(
    (m) => m.status === 'needs_human_attention'
  ).length;

  const toggleMistake = (id: string): void => {
    setExpandedMistakes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <aside className="space-y-5 lg:col-span-4">
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <button
          type="button"
          aria-expanded={mistakesPanelOpen}
          onClick={() => setMistakesPanelOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2">
            {mistakesPanelOpen ? (
              <ChevronDown className="h-4 w-4 text-stone-600" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 text-stone-600" aria-hidden="true" />
            )}
            <AlertOctagon className="h-4 w-4 text-orange-600" aria-hidden="true" />
            <h3 className="text-base font-bold text-stone-900">Mistakes Caught</h3>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-stone-700">
              {fixedCount} fixed
            </span>
            {attentionCount > 0 && (
              <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-orange-800">
                {attentionCount} flagged
              </span>
            )}
          </div>
        </button>

        {mistakesPanelOpen && (
          <div className="mt-4">
            {mistakes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50 p-5 text-center text-sm text-stone-600">
                <ShieldCheck
                  className="mx-auto mb-2 h-5 w-5 text-stone-500"
                  aria-hidden="true"
                />
                No mistakes logged on this run.
              </div>
            ) : (
              <div className="space-y-2.5">
                {mistakes.map((entry) => {
                  const isFlagged = entry.status === 'needs_human_attention';
                  const isExpanded = Boolean(expandedMistakes[entry.id]);

                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-stone-200 bg-stone-50/70"
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleMistake(entry.id)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          {isExpanded ? (
                            <ChevronDown
                              className="h-4 w-4 shrink-0 text-stone-600"
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronRight
                              className="h-4 w-4 shrink-0 text-stone-600"
                              aria-hidden="true"
                            />
                          )}
                          <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-xs font-semibold text-stone-700">
                            R{entry.round}
                          </span>
                          <span className="truncate text-sm font-medium text-stone-900">
                            {entry.stepTitle}: {entry.problem}
                          </span>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                            isFlagged
                              ? 'bg-orange-100 text-orange-800'
                              : 'bg-stone-200/80 text-stone-800'
                          }`}
                        >
                          {isFlagged ? (
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          )}
                          {isFlagged
                            ? 'Flagged'
                            : entry.status === 'fixed'
                              ? 'Fixed'
                              : 'Minor'}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-stone-200 bg-white px-3.5 py-3 text-sm">
                          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                            <span className="rounded bg-stone-100 px-2 py-0.5 font-semibold text-stone-700">
                              {entry.source === 'code_checks'
                                ? 'Code Check'
                                : "Devil's Advocate"}
                            </span>
                            <span className="rounded bg-orange-50 px-2 py-0.5 font-semibold uppercase text-orange-800">
                              {entry.severity}
                            </span>
                          </div>
                          <p className="leading-relaxed text-stone-800">
                            <strong className="font-semibold text-stone-900">
                              Problem:
                            </strong>{' '}
                            {entry.problem}
                          </p>
                          <p className="mt-1.5 leading-relaxed text-stone-700">
                            <strong className="font-semibold text-orange-700">
                              Fix:
                            </strong>{' '}
                            {entry.fix}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <button
          type="button"
          aria-expanded={debatePanelOpen}
          onClick={() => setDebatePanelOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2">
            {debatePanelOpen ? (
              <ChevronDown className="h-4 w-4 text-stone-600" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 text-stone-600" aria-hidden="true" />
            )}
            <MessagesSquare className="h-4 w-4 text-orange-600" aria-hidden="true" />
            <h3 className="text-base font-bold text-stone-900">Agent Debate</h3>
          </div>
          <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-stone-700">
            {events.length}
          </span>
        </button>

        {debatePanelOpen && (
          <div className="mt-4 max-h-72 space-y-2.5 overflow-y-auto pr-1">
            {events.map((ev, idx) => (
              <div
                key={`${ev.time}-${idx}`}
                className={`rounded-xl border p-3 text-xs ${
                  ev.status === 'rework' && ev.agent === 'devils_advocate'
                    ? 'border-orange-200 bg-orange-50/50'
                    : 'border-stone-200 bg-stone-50/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold text-stone-900">
                  <span className="uppercase">{ev.agent.replace('_', ' ')}</span>
                  <span className="font-mono text-stone-600">{ev.time}</span>
                </div>
                <p className="mt-1 leading-relaxed text-stone-700">{ev.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
});
