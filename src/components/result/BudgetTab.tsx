import { memo, useMemo, useState } from 'react';
import { Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { BudgetItem, EventInput, ReviewIssue } from '../../engine/types';
import { scaleBudgetItems } from '../../lib/plan-math';
import { LiveValidationBox } from './LiveValidationBox';

const DONUT_COLORS = ['#EA580C', '#1C1917', '#FB923C', '#57534E', '#FDBA74', '#A8A29E'];

const DONUT_RADIUS = 72;
const DONUT_STROKE = 26;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

interface BudgetTabProps {
  input: EventInput;
  budget: BudgetItem[];
  issues: ReviewIssue[];
  isEditing: boolean;
  isFinalApproved: boolean;
  onChangeBudget: (next: BudgetItem[]) => void;
  onApplyWhatIfScale: (
    nextGuests: number,
    nextBudget: number,
    scaledBudget: BudgetItem[]
  ) => void;
}

const BudgetDonutChart = memo(function BudgetDonutChart({
  items,
  totalBudget,
}: {
  items: BudgetItem[];
  totalBudget: number;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const { sum, segments } = useMemo(() => {
    const total = items.reduce((acc, item) => acc + Math.max(0, item.amount), 0);
    const safeSum = Math.max(1, total);
    let cumulativeOffset = 0;

    const segs = items.map((item, idx) => {
      const safeAmount = Math.max(0, item.amount);
      const fraction = safeAmount / safeSum;
      const pct = Math.round(fraction * 100);
      const dashLength = fraction * DONUT_CIRCUMFERENCE;
      const dashOffset = -cumulativeOffset;
      cumulativeOffset += dashLength;
      return {
        item,
        pct,
        idx,
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
        dashLength,
        dashOffset,
      };
    });

    return { sum: total, segments: segs };
  }, [items]);

  const activeSeg = hoveredIdx !== null ? segments[hoveredIdx] : null;

  return (
    <div className="flex flex-col items-center gap-6 rounded-2xl border border-stone-200 bg-stone-50/70 p-6 sm:flex-row sm:items-center">
      <div className="relative flex h-48 w-48 shrink-0 items-center justify-center">
        <svg
          viewBox="0 0 180 180"
          role="img"
          aria-label="Budget allocation donut chart"
          className="h-48 w-48 -rotate-90"
        >
          <circle
            cx="90"
            cy="90"
            r={DONUT_RADIUS}
            fill="none"
            stroke="#E7E5E4"
            strokeWidth={DONUT_STROKE}
          />
          {segments.map((seg) => (
            <circle
              key={`${seg.item.category}-${seg.idx}`}
              cx="90"
              cy="90"
              r={DONUT_RADIUS}
              fill="none"
              stroke={seg.color}
              strokeWidth={hoveredIdx === seg.idx ? DONUT_STROKE + 4 : DONUT_STROKE}
              strokeDasharray={`${seg.dashLength} ${DONUT_CIRCUMFERENCE}`}
              strokeDashoffset={seg.dashOffset}
              className="cursor-pointer transition-all duration-150"
              onMouseEnter={() => setHoveredIdx(seg.idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <span className="text-xs font-medium text-stone-600">
            {activeSeg ? `${activeSeg.pct}%` : 'Total'}
          </span>
          <span className="font-mono text-base font-extrabold text-stone-900">
            ₹{(activeSeg ? activeSeg.item.amount : sum).toLocaleString('en-IN')}
          </span>
        </div>
      </div>

      <div className="w-full flex-1 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-3 text-sm">
          <span className="text-stone-600">
            Target budget:{' '}
            <strong className="font-mono text-stone-900">
              ₹{totalBudget.toLocaleString('en-IN')}
            </strong>
          </span>
          <span
            className={`font-mono font-bold ${
              sum > totalBudget ? 'text-orange-700' : 'text-stone-900'
            }`}
          >
            Allocated: ₹{sum.toLocaleString('en-IN')}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {segments.map((seg) => (
            <div
              key={`${seg.item.category}-${seg.idx}`}
              onMouseEnter={() => setHoveredIdx(seg.idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                hoveredIdx === seg.idx
                  ? 'border-orange-300 bg-white'
                  : 'border-transparent bg-transparent'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="truncate font-medium text-stone-800">
                  {seg.item.category}
                </span>
              </div>
              <span className="shrink-0 font-mono font-semibold text-stone-700">
                {seg.pct}%
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

/** Budget tab with What-If guest/budget scaler, donut chart, and inline editor. */
export const BudgetTab = memo(function BudgetTab({
  input,
  budget,
  issues,
  isEditing,
  isFinalApproved,
  onChangeBudget,
  onApplyWhatIfScale,
}: BudgetTabProps) {
  const [whatIfOpen, setWhatIfOpen] = useState(false);
  const [whatIfGuests, setWhatIfGuests] = useState(input.guests);
  const [whatIfBudget, setWhatIfBudget] = useState(input.budget);

  const budgetSum = useMemo(
    () =>
      Math.max(
        1,
        budget.reduce((acc, item) => acc + Math.max(0, item.amount), 0)
      ),
    [budget]
  );

  const updateItem = (idx: number, patch: Partial<BudgetItem>): void => {
    onChangeBudget(budget.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const addItem = (): void => {
    onChangeBudget([
      ...budget,
      { category: 'Additional Line Item', amount: 0, note: '' },
    ]);
  };

  const removeItem = (idx: number): void => {
    onChangeBudget(budget.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-6">
      <LiveValidationBox issues={issues} />

      <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
        <button
          type="button"
          aria-expanded={whatIfOpen}
          onClick={() => {
            setWhatIfGuests(input.guests);
            setWhatIfBudget(input.budget);
            setWhatIfOpen((v) => !v);
          }}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-orange-600" aria-hidden="true" />
            <span className="text-sm font-bold text-stone-900">
              What-If Guest &amp; Budget Simulator
            </span>
          </div>
          <span className="font-mono text-xs font-semibold text-stone-600">
            ~₹
            {Math.round(input.budget / Math.max(1, input.guests)).toLocaleString(
              'en-IN'
            )}
            /guest
          </span>
        </button>

        {whatIfOpen && (
          <div className="mt-4 space-y-4 border-t border-stone-200 pt-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex justify-between text-xs font-semibold text-stone-700">
                  <label htmlFor="whatIfGuests">Simulated Guests</label>
                  <span className="font-mono">{whatIfGuests}</span>
                </div>
                <input
                  id="whatIfGuests"
                  type="range"
                  min={10}
                  max={Math.max(300, input.guests * 3)}
                  step={5}
                  value={whatIfGuests}
                  onChange={(e) => setWhatIfGuests(Number(e.target.value))}
                  className="w-full accent-orange-600"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs font-semibold text-stone-700">
                  <label htmlFor="whatIfBudget">Simulated Budget (₹)</label>
                  <span className="font-mono">
                    ₹{whatIfBudget.toLocaleString('en-IN')}
                  </span>
                </div>
                <input
                  id="whatIfBudget"
                  type="range"
                  min={10000}
                  max={Math.max(500000, input.budget * 3)}
                  step={5000}
                  value={whatIfBudget}
                  onChange={(e) => setWhatIfBudget(Number(e.target.value))}
                  className="w-full accent-orange-600"
                />
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200 bg-white p-3 sm:flex-row sm:items-center">
              <div className="text-xs text-stone-700">
                Projected per guest:{' '}
                <strong className="font-mono text-sm text-orange-700">
                  ₹
                  {Math.round(whatIfBudget / Math.max(1, whatIfGuests)).toLocaleString(
                    'en-IN'
                  )}
                  /guest
                </strong>
              </div>
              {!isFinalApproved && (
                <button
                  type="button"
                  onClick={() => {
                    onApplyWhatIfScale(
                      whatIfGuests,
                      whatIfBudget,
                      scaleBudgetItems(budget, whatIfBudget)
                    );
                    setWhatIfOpen(false);
                  }}
                  className="inline-flex min-h-[36px] items-center justify-center rounded-lg bg-orange-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
                >
                  Apply scaled split
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <BudgetDonutChart items={budget} totalBudget={input.budget} />

      {isEditing && !isFinalApproved ? (
        <div className="space-y-3">
          {budget.map((item, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-stone-200 bg-stone-50 p-3.5"
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={item.category}
                  onChange={(e) => updateItem(idx, { category: e.target.value })}
                  aria-label={`Budget category ${idx + 1}`}
                  placeholder="Category"
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-stone-900 focus:border-orange-600 focus:outline-none sm:col-span-2"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={item.amount}
                    onChange={(e) =>
                      updateItem(idx, { amount: Number(e.target.value) || 0 })
                    }
                    aria-label={`Budget amount INR ${idx + 1}`}
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label={`Remove budget item ${idx + 1}`}
                    onClick={() => removeItem(idx)}
                    className="rounded-lg border border-stone-200 bg-white p-2 text-stone-600 hover:text-stone-900"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={item.note}
                onChange={(e) => updateItem(idx, { note: e.target.value })}
                aria-label={`Budget note ${idx + 1}`}
                placeholder="Allocation note"
                className="mt-2 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-700 focus:border-orange-600 focus:outline-none"
              />
            </div>
          ))}

          <button
            type="button"
            onClick={addItem}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-2 text-xs font-bold text-stone-700 hover:border-orange-600 hover:text-orange-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add budget category
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {budget.map((item, idx) => {
            const pct = Math.round((Math.max(0, item.amount) / budgetSum) * 100);
            return (
              <div
                key={`${item.category}-row-${idx}`}
                className="flex flex-col justify-between gap-2 rounded-xl border border-stone-200 bg-white p-4 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-3">
                  <span
                    className="mt-1.5 h-3 w-3 shrink-0 rounded-full"
                    style={{
                      backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length],
                    }}
                  />
                  <div>
                    <h3 className="text-sm font-bold text-stone-900">
                      {item.category}
                    </h3>
                    <p className="mt-0.5 text-sm leading-relaxed text-stone-600">
                      {item.note}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 pl-6 sm:pl-0 sm:text-right">
                  <div className="font-mono text-sm font-bold text-stone-900">
                    ₹{item.amount.toLocaleString('en-IN')}
                  </div>
                  <div className="font-mono text-xs text-stone-600">{pct}%</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
