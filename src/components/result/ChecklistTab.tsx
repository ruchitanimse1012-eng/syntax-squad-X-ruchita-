import { memo } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { ChecklistItem, ReviewIssue } from '../../engine/types';
import { LiveValidationBox } from './LiveValidationBox';

interface ChecklistTabProps {
  eventDate: string;
  checklist: ChecklistItem[];
  checkedTasks: Record<number, boolean>;
  issues: ReviewIssue[];
  isEditing: boolean;
  isFinalApproved: boolean;
  onToggleTask: (idx: number) => void;
  onChangeChecklist: (next: ChecklistItem[]) => void;
}

/** Tickable execution checklist view and inline editor. */
export const ChecklistTab = memo(function ChecklistTab({
  eventDate,
  checklist,
  checkedTasks,
  issues,
  isEditing,
  isFinalApproved,
  onToggleTask,
  onChangeChecklist,
}: ChecklistTabProps) {
  const updateItem = (idx: number, patch: Partial<ChecklistItem>): void => {
    onChangeChecklist(
      checklist.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const addItem = (): void => {
    onChangeChecklist([
      ...checklist,
      { task: 'New preparation task', owner: 'Event Lead', due: eventDate },
    ]);
  };

  const removeItem = (idx: number): void => {
    onChangeChecklist(checklist.filter((_, i) => i !== idx));
  };

  return (
    <div>
      <LiveValidationBox issues={issues} />

      {isEditing && !isFinalApproved ? (
        <div className="space-y-3">
          {checklist.map((item, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-stone-200 bg-stone-50 p-3.5"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={item.task}
                  onChange={(e) => updateItem(idx, { task: e.target.value })}
                  aria-label={`Checklist task ${idx + 1}`}
                  placeholder="Task description"
                  className="flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-medium text-stone-900 focus:border-orange-600 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={`Remove checklist task ${idx + 1}`}
                  onClick={() => removeItem(idx)}
                  className="rounded-lg border border-stone-200 bg-white p-2 text-stone-600 hover:text-stone-900"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={item.owner}
                  onChange={(e) => updateItem(idx, { owner: e.target.value })}
                  aria-label={`Checklist owner ${idx + 1}`}
                  placeholder="Owner"
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                />
                <input
                  type="date"
                  value={item.due}
                  onChange={(e) => updateItem(idx, { due: e.target.value })}
                  aria-label={`Checklist due date ${idx + 1}`}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                />
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={addItem}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-2 text-xs font-bold text-stone-700 hover:border-orange-600 hover:text-orange-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add task
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {checklist.map((item, idx) => {
            const checked = Boolean(checkedTasks[idx]);
            return (
              <label
                key={`${item.task}-${idx}`}
                className={`flex cursor-pointer flex-col gap-2.5 rounded-xl border p-4 transition sm:flex-row sm:items-start sm:justify-between ${
                  checked
                    ? 'border-stone-200 bg-stone-50/60'
                    : 'border-stone-200 bg-white hover:border-stone-300'
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleTask(idx)}
                    className="mt-1 h-4 w-4 rounded border-stone-300 accent-orange-600"
                  />
                  <div>
                    <span className="inline-block rounded-md bg-stone-100 px-2 py-0.5 font-mono text-xs font-semibold text-stone-700">
                      Due {item.due}
                    </span>
                    <p
                      className={`mt-1.5 text-sm leading-relaxed ${
                        checked
                          ? 'text-stone-500 line-through'
                          : 'font-medium text-stone-900'
                      }`}
                    >
                      {item.task}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 pl-7 text-xs font-medium text-stone-600 sm:pl-0">
                  {item.owner}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
});
