import { memo } from 'react';
import { CalendarPlus, Plus, Trash2 } from 'lucide-react';
import type { EventInput, ReviewIssue, ScheduleItem } from '../../engine/types';
import { computeDurationLabel } from '../../lib/plan-math';
import { downloadEventIcs } from '../../utils/exportIcs';
import { LiveValidationBox } from './LiveValidationBox';

interface ScheduleTabProps {
  input: EventInput;
  schedule: ScheduleItem[];
  issues: ReviewIssue[];
  isEditing: boolean;
  isFinalApproved: boolean;
  onChangeSchedule: (next: ScheduleItem[]) => void;
}

/** Schedule vertical timeline view and inline editor with .ics export. */
export const ScheduleTab = memo(function ScheduleTab({
  input,
  schedule,
  issues,
  isEditing,
  isFinalApproved,
  onChangeSchedule,
}: ScheduleTabProps) {
  const updateItem = (idx: number, patch: Partial<ScheduleItem>): void => {
    onChangeSchedule(
      schedule.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const addItem = (): void => {
    const lastEnd = schedule[schedule.length - 1]?.end ?? '17:00';
    onChangeSchedule([
      ...schedule,
      { start: lastEnd, end: '23:59', title: 'New session', owner: 'Event Lead' },
    ]);
  };

  const removeItem = (idx: number): void => {
    onChangeSchedule(schedule.filter((_, i) => i !== idx));
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-stone-600">
          {schedule.length} scheduled block{schedule.length === 1 ? '' : 's'}
        </span>
        <button
          type="button"
          onClick={() => downloadEventIcs(input, schedule)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 transition hover:border-orange-600 hover:text-orange-700"
        >
          <CalendarPlus className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
          Add to Calendar (.ics)
        </button>
      </div>

      <LiveValidationBox issues={issues} />

      {isEditing && !isFinalApproved ? (
        <div className="space-y-3">
          {schedule.map((item, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-stone-200 bg-stone-50 p-3.5"
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <input
                  type="text"
                  value={item.start}
                  onChange={(e) => updateItem(idx, { start: e.target.value })}
                  aria-label={`Block ${idx + 1} start time`}
                  placeholder="09:00"
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                />
                <input
                  type="text"
                  value={item.end}
                  onChange={(e) => updateItem(idx, { end: e.target.value })}
                  aria-label={`Block ${idx + 1} end time`}
                  placeholder="10:00"
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                />
                <input
                  type="text"
                  value={item.owner}
                  onChange={(e) => updateItem(idx, { owner: e.target.value })}
                  aria-label={`Block ${idx + 1} owner`}
                  placeholder="Owner"
                  className="col-span-2 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                />
              </div>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  value={item.title}
                  onChange={(e) => updateItem(idx, { title: e.target.value })}
                  aria-label={`Block ${idx + 1} title`}
                  placeholder="Session title"
                  className="flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-medium text-stone-900 focus:border-orange-600 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={`Remove schedule block ${idx + 1}`}
                  onClick={() => removeItem(idx)}
                  className="rounded-lg border border-stone-200 bg-white p-2 text-stone-600 hover:text-stone-900"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={addItem}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-2 text-xs font-bold text-stone-700 hover:border-orange-600 hover:text-orange-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add time block
          </button>
        </div>
      ) : (
        <div className="relative pl-6 sm:pl-8">
          <div className="absolute top-2 bottom-2 left-2.5 w-px bg-stone-200 sm:left-3.5" />
          <div className="space-y-6">
            {schedule.map((item, idx) => {
              const duration = computeDurationLabel(item.start, item.end);
              return (
                <div key={`${item.start}-${idx}`} className="relative">
                  <span
                    className={`absolute top-1.5 -left-[19px] h-3 w-3 rounded-full border-2 border-white sm:-left-[23px] ${
                      idx === 0 ? 'bg-orange-600' : 'bg-stone-400'
                    }`}
                  />
                  <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-orange-700">
                          {item.start} – {item.end}
                        </span>
                        {duration && (
                          <span className="rounded-full bg-stone-200/80 px-2.5 py-0.5 font-mono text-xs font-medium text-stone-700">
                            {duration}
                          </span>
                        )}
                      </div>
                      <span className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-xs font-medium text-stone-700">
                        {item.owner}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-stone-900">
                      {item.title}
                    </h3>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});
