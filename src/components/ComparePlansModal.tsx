import { useEffect, useState } from 'react';
import { X, ArrowLeftRight, FolderOpen } from 'lucide-react';
import type { SavedEventPlan } from '../utils/savedPlans';

interface ComparePlansModalProps {
  open: boolean;
  plans: SavedEventPlan[];
  onClose: () => void;
  onOpenPlan: (plan: SavedEventPlan) => void;
}

function PlanMetricsColumn({
  plan,
  onOpen,
}: {
  plan: SavedEventPlan;
  onOpen: () => void;
}) {
  const perGuest = Math.round(plan.input.budget / Math.max(1, plan.input.guests));
  const firstStart = plan.approved.schedule[0]?.start ?? '—';
  const lastEnd = plan.approved.schedule[plan.approved.schedule.length - 1]?.end ?? '—';
  const reserve =
    plan.approved.budget.find((b) =>
      /(reserve|contingency|emergency|buffer)/i.test(`${b.category} ${b.note}`)
    )?.amount ?? 0;

  return (
    <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-sm">
      <div>
        <h4 className="font-bold text-stone-900">{plan.input.eventType}</h4>
        <p className="text-xs text-stone-500">{plan.input.date}</p>
      </div>

      <dl className="space-y-2 border-t border-stone-200 pt-3 text-xs">
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Health Score</dt>
          <dd className="font-mono font-bold text-orange-700">
            {plan.health.score}/100
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Guests</dt>
          <dd className="font-mono font-semibold text-stone-900">
            {plan.input.guests}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Total Budget</dt>
          <dd className="font-mono font-semibold text-stone-900">
            ₹{plan.input.budget.toLocaleString('en-IN')}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Cost / Guest</dt>
          <dd className="font-mono font-semibold text-stone-900">
            ₹{perGuest.toLocaleString('en-IN')}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Reserve</dt>
          <dd className="font-mono font-semibold text-stone-900">
            ₹{reserve.toLocaleString('en-IN')}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Schedule Window</dt>
          <dd className="font-mono font-semibold text-stone-900">
            {firstStart} – {lastEnd} ({plan.approved.schedule.length} blocks)
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Checklist Tasks</dt>
          <dd className="font-mono font-semibold text-stone-900">
            {plan.approved.checklist.length}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Mistakes Fixed</dt>
          <dd className="font-mono font-semibold text-stone-900">
            {plan.mistakes.filter((m) => m.status === 'fixed').length}
          </dd>
        </div>
      </dl>

      <button
        type="button"
        onClick={onOpen}
        className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:border-orange-600 hover:text-orange-700"
      >
        <FolderOpen className="h-3.5 w-3.5" />
        Open this plan
      </button>
    </div>
  );
}

export function ComparePlansModal({
  open,
  plans,
  onClose,
  onOpenPlan,
}: ComparePlansModalProps): React.JSX.Element | null {
  const [leftId, setLeftId] = useState<string>(() => plans[0]?.id ?? '');
  const [rightId, setRightId] = useState<string>(() => plans[1]?.id ?? '');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || plans.length < 2) return null;

  const leftPlan = plans.find((p) => p.id === leftId) ?? plans[0];
  const rightPlan = plans.find((p) => p.id === rightId) ?? plans[1];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-plans-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-3 sm:p-4"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-stone-200 pb-4">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-orange-600" aria-hidden="true" />
            <h2 id="compare-plans-title" className="text-lg font-bold text-stone-900">
              Compare Saved Plans
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close comparison modal"
            onClick={onClose}
            className="rounded-lg border border-stone-200 bg-stone-50 p-2 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            value={leftPlan.id}
            onChange={(e) => setLeftId(e.target.value)}
            aria-label="Select first plan"
            className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-900 focus:border-orange-600 focus:outline-none"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.input.eventType} ({p.input.date})
              </option>
            ))}
          </select>

          <select
            value={rightPlan.id}
            onChange={(e) => setRightId(e.target.value)}
            aria-label="Select second plan"
            className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-900 focus:border-orange-600 focus:outline-none"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.input.eventType} ({p.input.date})
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <PlanMetricsColumn
            plan={leftPlan}
            onOpen={() => {
              onClose();
              onOpenPlan(leftPlan);
            }}
          />
          <PlanMetricsColumn
            plan={rightPlan}
            onOpen={() => {
              onClose();
              onOpenPlan(rightPlan);
            }}
          />
        </div>
      </div>
    </div>
  );
}
export default ComparePlansModal;
