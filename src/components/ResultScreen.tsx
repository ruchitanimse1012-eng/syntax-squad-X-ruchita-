import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckSquare,
  Pencil,
  PieChart,
  RotateCcw,
  Send,
} from 'lucide-react';
import { STEP_TITLES } from '../engine/prompts';
import type {
  ApprovedOutputs,
  BudgetItem,
  EngineEvent,
  EngineMode,
  EventInput,
  HealthScoreState,
  MistakeLogEntry,
  PlanStepId,
} from '../engine/types';
import {
  runBudgetCodeChecks,
  runChecklistCodeChecks,
  runScheduleCodeChecks,
} from '../lib/validators';
import { ApprovalBar } from './result/ApprovalBar';
import { BudgetTab } from './result/BudgetTab';
import { ChecklistTab } from './result/ChecklistTab';
import { MistakesSidebar } from './result/MistakesSidebar';
import { ScheduleTab } from './result/ScheduleTab';
import { ShareTab } from './result/ShareTab';

interface ResultScreenProps {
  input: EventInput;
  engineMode: EngineMode;
  approved: Required<ApprovedOutputs>;
  flaggedSteps: PlanStepId[];
  mistakes: MistakeLogEntry[];
  events: EngineEvent[];
  health: HealthScoreState;
  checkedTasks: Record<number, boolean>;
  isFinalApproved: boolean;
  onToggleTask: (idx: number) => void;
  onUpdateApproved: (next: Required<ApprovedOutputs>) => void;
  onApplyWhatIfScale: (
    nextGuests: number,
    nextBudget: number,
    scaledBudget: BudgetItem[]
  ) => void;
  onApprove: () => void;
  onRequestRevision: (stepId: PlanStepId, comment: string) => void;
  onPlanAnother: () => void;
}

type ResultTab = 'schedule' | 'budget' | 'checklist' | 'share';

/** Screen 3: Tabs for Schedule, Budget, Checklist, Invites, Mistakes panel, and Approve bar. */
export function ResultScreen({
  input,
  engineMode,
  approved,
  flaggedSteps,
  mistakes,
  events,
  health,
  checkedTasks,
  isFinalApproved,
  onToggleTask,
  onUpdateApproved,
  onApplyWhatIfScale,
  onApprove,
  onRequestRevision,
  onPlanAnother,
}: ResultScreenProps): React.JSX.Element {
  const [activeTab, setActiveTab] = useState<ResultTab>('schedule');
  const [isEditing, setIsEditing] = useState(false);

  const scheduleIssues = useMemo(
    () => runScheduleCodeChecks(approved.schedule),
    [approved.schedule]
  );
  const budgetIssues = useMemo(
    () => runBudgetCodeChecks(approved.budget, input),
    [approved.budget, input]
  );
  const checklistIssues = useMemo(
    () => runChecklistCodeChecks(approved.checklist, input),
    [approved.checklist, input]
  );

  const totalLiveErrors =
    scheduleIssues.length + budgetIssues.length + checklistIssues.length;

  const completedTasks = approved.checklist.filter((_, idx) =>
    Boolean(checkedTasks[idx])
  ).length;

  return (
    <div className="mx-auto max-w-6xl pb-36 sm:pb-32">
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-orange-700">
              {isFinalApproved
                ? 'Approved event plan'
                : 'Draft ready for human approval'}
            </p>
            <span className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-mono text-xs font-bold text-orange-800">
              Health Score: {health.score}/100
            </span>
            {engineMode === 'demo_backup' && (
              <span className="rounded-full border border-stone-300 bg-white px-2.5 py-0.5 text-xs font-medium text-stone-700">
                Demo Mode (Sample Backup Output)
              </span>
            )}
          </div>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
            {input.eventType}
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            {input.date} • {input.guests} guests • ₹
            {input.budget.toLocaleString('en-IN')}
          </p>
        </div>

        <button
          type="button"
          onClick={onPlanAnother}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 self-start rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 transition hover:border-stone-400 hover:bg-stone-50 sm:self-auto"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Plan another event
        </button>
      </div>

      {flaggedSteps.length > 0 && !isFinalApproved && (
        <div
          role="status"
          className="mb-6 flex items-start gap-3 rounded-2xl border border-orange-300 bg-orange-50 p-4 text-sm text-orange-900"
        >
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-orange-600"
            aria-hidden="true"
          />
          <div>
            <p className="font-bold">Needs human attention</p>
            <p className="mt-0.5 text-stone-700">
              The following step(s) reached the 3-round rework limit and need your
              review:{' '}
              <strong>{flaggedSteps.map((s) => STEP_TITLES[s]).join(', ')}</strong>.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <div className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
            <div className="flex flex-col gap-3 border-b border-stone-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="tablist"
                aria-label="Event plan sections"
                className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'schedule'}
                  onClick={() => setActiveTab('schedule')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                    activeTab === 'schedule'
                      ? 'bg-orange-600 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Schedule</span>
                  {(flaggedSteps.includes('schedule') || scheduleIssues.length > 0) && (
                    <AlertTriangle
                      className="h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'budget'}
                  onClick={() => setActiveTab('budget')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                    activeTab === 'budget'
                      ? 'bg-orange-600 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <PieChart className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Budget</span>
                  {(flaggedSteps.includes('budget') || budgetIssues.length > 0) && (
                    <AlertTriangle
                      className="h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'checklist'}
                  onClick={() => setActiveTab('checklist')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                    activeTab === 'checklist'
                      ? 'bg-orange-600 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <CheckSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Checklist ({completedTasks}/{approved.checklist.length})
                  </span>
                  {(flaggedSteps.includes('checklist') ||
                    checklistIssues.length > 0) && (
                    <AlertTriangle
                      className="h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'share'}
                  onClick={() => setActiveTab('share')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                    activeTab === 'share'
                      ? 'bg-orange-600 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Invites &amp; Brief</span>
                </button>
              </div>

              {!isFinalApproved && activeTab !== 'share' && (
                <button
                  type="button"
                  onClick={() => setIsEditing((v) => !v)}
                  className={`inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    isEditing
                      ? 'border-orange-600 bg-orange-50 text-orange-700'
                      : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  {isEditing ? 'Done editing' : 'Edit plan'}
                </button>
              )}
            </div>

            <div className="mt-6">
              {activeTab === 'schedule' && (
                <ScheduleTab
                  input={input}
                  schedule={approved.schedule}
                  issues={scheduleIssues}
                  isEditing={isEditing}
                  isFinalApproved={isFinalApproved}
                  onChangeSchedule={(next) =>
                    onUpdateApproved({ ...approved, schedule: next })
                  }
                />
              )}

              {activeTab === 'budget' && (
                <BudgetTab
                  input={input}
                  budget={approved.budget}
                  issues={budgetIssues}
                  isEditing={isEditing}
                  isFinalApproved={isFinalApproved}
                  onChangeBudget={(next) =>
                    onUpdateApproved({ ...approved, budget: next })
                  }
                  onApplyWhatIfScale={onApplyWhatIfScale}
                />
              )}

              {activeTab === 'checklist' && (
                <ChecklistTab
                  eventDate={input.date}
                  checklist={approved.checklist}
                  checkedTasks={checkedTasks}
                  issues={checklistIssues}
                  isEditing={isEditing}
                  isFinalApproved={isFinalApproved}
                  onToggleTask={onToggleTask}
                  onChangeChecklist={(next) =>
                    onUpdateApproved({ ...approved, checklist: next })
                  }
                />
              )}

              {activeTab === 'share' && <ShareTab input={input} approved={approved} />}
            </div>
          </div>
        </div>

        <MistakesSidebar mistakes={mistakes} events={events} />
      </div>

      <ApprovalBar
        input={input}
        engineMode={engineMode}
        approved={approved}
        mistakes={mistakes}
        health={health}
        checkedTasks={checkedTasks}
        isFinalApproved={isFinalApproved}
        totalLiveErrors={totalLiveErrors}
        onApprove={() => {
          setIsEditing(false);
          onApprove();
        }}
        onRequestRevision={(stepId, comment) => {
          setIsEditing(false);
          onRequestRevision(stepId, comment);
        }}
      />
    </div>
  );
}
export default ResultScreen;
