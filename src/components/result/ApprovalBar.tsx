import { memo, useState } from 'react';
import {
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileDown,
  MessageSquarePlus,
} from 'lucide-react';
import { STEP_ORDER, STEP_TITLES } from '../../engine/prompts';
import type {
  ApprovedOutputs,
  EngineMode,
  EventInput,
  HealthScoreState,
  MistakeLogEntry,
  PlanStepId,
} from '../../engine/types';
import { downloadEventIcs } from '../../utils/exportIcs';

interface ApprovalBarProps {
  input: EventInput;
  engineMode: EngineMode;
  approved: Required<ApprovedOutputs>;
  mistakes: MistakeLogEntry[];
  health: HealthScoreState;
  checkedTasks: Record<number, boolean>;
  isFinalApproved: boolean;
  totalLiveErrors: number;
  onApprove: () => void;
  onRequestRevision: (stepId: PlanStepId, comment: string) => void;
}

/** Fixed bottom bar handling Human Approval, step revision, and exports. */
export const ApprovalBar = memo(function ApprovalBar({
  input,
  engineMode,
  approved,
  mistakes,
  health,
  checkedTasks,
  isFinalApproved,
  totalLiveErrors,
  onApprove,
  onRequestRevision,
}: ApprovalBarProps) {
  const [showRevisionBox, setShowRevisionBox] = useState(false);
  const [revisionStep, setRevisionStep] = useState<PlanStepId>('schedule');
  const [revisionNote, setRevisionNote] = useState('');
  const [copiedMd, setCopiedMd] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const handleCopyMarkdown = async (): Promise<void> => {
    const budgetTotal = Math.max(
      1,
      approved.budget.reduce((acc, item) => acc + item.amount, 0)
    );
    const md = [
      `# ${input.eventType} — Approved Event Plan`,
      `- **Date:** ${input.date}`,
      `- **Guests:** ${input.guests}`,
      `- **Budget:** ₹${input.budget.toLocaleString('en-IN')}`,
      '',
      '## Schedule',
      ...approved.schedule.map(
        (s) => `- **${s.start}–${s.end}** — ${s.title} _[${s.owner}]_`
      ),
      '',
      '## Budget Split',
      ...approved.budget.map(
        (b) =>
          `- **${b.category}:** ₹${b.amount.toLocaleString('en-IN')} (${Math.round(
            (b.amount / budgetTotal) * 100
          )}%) — ${b.note}`
      ),
      '',
      '## Checklist',
      ...approved.checklist.map(
        (c, idx) =>
          `- [${checkedTasks[idx] ? 'x' : ' '}] **${c.due}** ${c.task} _[${c.owner}]_`
      ),
    ].join('\n');

    await navigator.clipboard.writeText(md);
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1800);
  };

  const handleDownloadJson = (): void => {
    const blob = new Blob(
      [JSON.stringify({ input, approved: isFinalApproved, plan: approved }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${input.eventType.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-plan.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = async (): Promise<void> => {
    setPdfBusy(true);
    try {
      const { downloadEventPlanPdf } = await import('../../utils/exportPdf');
      downloadEventPlanPdf({
        input,
        approved,
        mistakes,
        health,
        engineMode,
        checkedTasks,
      });
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white">
      <div className="mx-auto max-w-6xl px-4 py-3.5 sm:px-6">
        {!isFinalApproved ? (
          <div className="space-y-3">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <p className="text-sm font-bold text-stone-900">
                  {totalLiveErrors > 0
                    ? 'Fix live validation issue(s) before approving'
                    : 'Human approval required before finalizing'}
                </p>
                <p className="text-xs text-stone-600">
                  {totalLiveErrors > 0
                    ? `${totalLiveErrors} code-check error(s) detected in your edited plan.`
                    : 'Review or edit the timeline, budget split, and checklist, then approve.'}
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => setShowRevisionBox((v) => !v)}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50"
                >
                  <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                  Request revision
                </button>
                <button
                  type="button"
                  disabled={totalLiveErrors > 0}
                  onClick={onApprove}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-6 py-2 text-sm font-bold text-white transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-700"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Approve
                </button>
              </div>
            </div>

            {showRevisionBox && (
              <form
                className="flex flex-col gap-2 border-t border-stone-200 pt-3 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!revisionNote.trim()) return;
                  onRequestRevision(revisionStep, revisionNote.trim());
                  setRevisionNote('');
                  setShowRevisionBox(false);
                }}
              >
                <select
                  value={revisionStep}
                  onChange={(e) => setRevisionStep(e.target.value as PlanStepId)}
                  aria-label="Step to revise"
                  className="min-h-[42px] rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-semibold text-stone-800 focus:border-orange-600 focus:outline-none"
                >
                  {STEP_ORDER.map((id) => (
                    <option key={id} value={id}>
                      Revise: {STEP_TITLES[id]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={revisionNote}
                  onChange={(e) => setRevisionNote(e.target.value)}
                  aria-label="Revision comment"
                  placeholder="Comment for the chosen step (re-checks later steps automatically)..."
                  className="min-h-[42px] flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2 text-sm text-stone-900 placeholder:text-stone-500 focus:border-orange-600 focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[42px] rounded-xl bg-stone-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-stone-800"
                >
                  Send to agents
                </button>
              </form>
            )}
          </div>
        ) : (
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <CheckCircle2
                className="h-5 w-5 shrink-0 text-orange-600"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-bold text-stone-900">
                  Plan approved &amp; saved
                </p>
                <p className="text-xs text-stone-600">
                  Ready to export or share for {input.eventType}.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 sm:flex-initial"
              >
                {copiedMd ? (
                  <Check className="h-4 w-4 text-orange-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                {copiedMd ? 'Copied' : 'Markdown'}
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 sm:flex-initial"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                JSON
              </button>
              <button
                type="button"
                onClick={() => downloadEventIcs(input, approved.schedule)}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 sm:flex-initial"
              >
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                .ics
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-orange-700 disabled:opacity-60 sm:flex-initial"
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
                {pdfBusy ? 'Generating...' : 'Download PDF'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
