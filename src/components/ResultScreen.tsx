import { useMemo, useState } from 'react';
import {
  CalendarClock,
  PieChart,
  CheckSquare,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  AlertOctagon,
  AlertTriangle,
  ShieldCheck,
  Copy,
  Check,
  Download,
  FileDown,
  MessageSquarePlus,
  RotateCcw,
  MessagesSquare,
  Pencil,
  Plus,
  Trash2,
  Send,
  Mail,
  MessageCircle,
  CalendarPlus,
  SlidersHorizontal,
} from 'lucide-react';
import {
  runBudgetCodeChecks,
  runChecklistCodeChecks,
  runScheduleCodeChecks,
} from '../engine/codeChecks';
import { STEP_ORDER, STEP_TITLES } from '../engine/prompts';
import type {
  ApprovedOutputs,
  BudgetItem,
  ChecklistItem,
  EngineEvent,
  EngineMode,
  EventInput,
  HealthScoreState,
  MistakeLogEntry,
  PlanStepId,
  ReviewIssue,
  ScheduleItem,
} from '../engine/types';
import { scaleBudgetItems } from '../utils/budgetScaler';
import { downloadEventIcs } from '../utils/exportIcs';
import { downloadEventPlanPdf } from '../utils/exportPdf';
import {
  buildGuestInviteDraft,
  buildVendorBriefDraft,
} from '../utils/shareTemplates';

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
  onApplyWhatIfScale: (nextGuests: number, nextBudget: number, scaledBudget: BudgetItem[]) => void;
  onApprove: () => void;
  onRequestRevision: (stepId: PlanStepId, comment: string) => void;
  onPlanAnother: () => void;
}

type ResultTab = 'schedule' | 'budget' | 'checklist' | 'share';

const DONUT_COLORS = [
  '#EA580C', // orange-600
  '#1C1917', // stone-900
  '#FB923C', // orange-400
  '#57534E', // stone-600
  '#FDBA74', // orange-300
  '#A8A29E', // stone-400
];

function computeDurationLabel(start: string, end: string): string {
  const s = start.match(/^(\d{1,2}):(\d{2})$/);
  const e = end.match(/^(\d{1,2}):(\d{2})$/);
  if (!s || !e) return '';
  const diff = Number(e[1]) * 60 + Number(e[2]) - (Number(s[1]) * 60 + Number(s[2]));
  if (diff <= 0) return '';
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins} min`;
}

function LiveValidationBox({ issues }: { issues: ReviewIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <div className="mb-4 rounded-xl border border-orange-300 bg-orange-50 p-3.5 text-sm text-orange-950">
      <div className="flex items-center gap-2 font-bold text-orange-800">
        <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" />
        <span>Live validation check failed ({issues.length})</span>
      </div>
      <ul className="mt-2 space-y-1.5 text-xs text-stone-800">
        {issues.map((issue, idx) => (
          <li key={idx}>
            <strong>Problem:</strong> {issue.problem}{' '}
            <span className="text-orange-800">({issue.fix})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BudgetDonutChart({
  items,
  totalBudget,
}: {
  items: BudgetItem[];
  totalBudget: number;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const sum = items.reduce((acc, item) => acc + Math.max(0, item.amount), 0);
  const safeSum = Math.max(1, sum);

  const radius = 72;
  const strokeWidth = 26;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;
  const segments = items.map((item, idx) => {
    const safeAmount = Math.max(0, item.amount);
    const fraction = safeAmount / safeSum;
    const pct = Math.round(fraction * 100);
    const dashLength = fraction * circumference;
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

  const activeSeg = hoveredIdx !== null ? segments[hoveredIdx] : null;

  return (
    <div className="flex flex-col items-center gap-6 rounded-2xl border border-stone-200 bg-stone-50/70 p-6 sm:flex-row sm:items-center">
      <div className="relative flex h-48 w-48 shrink-0 items-center justify-center">
        <svg viewBox="0 0 180 180" className="h-48 w-48 -rotate-90">
          <circle
            cx="90"
            cy="90"
            r={radius}
            fill="none"
            stroke="#E7E5E4"
            strokeWidth={strokeWidth}
          />
          {segments.map((seg) => (
            <circle
              key={`${seg.item.category}-${seg.idx}`}
              cx="90"
              cy="90"
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={hoveredIdx === seg.idx ? strokeWidth + 4 : strokeWidth}
              strokeDasharray={`${seg.dashLength} ${circumference}`}
              strokeDashoffset={seg.dashOffset}
              className="cursor-pointer transition-all duration-150"
              onMouseEnter={() => setHoveredIdx(seg.idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <span className="text-xs font-medium text-stone-500">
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
}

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
}: ResultScreenProps) {
  const [activeTab, setActiveTab] = useState<ResultTab>('schedule');
  const [isEditing, setIsEditing] = useState(false);
  const [whatIfOpen, setWhatIfOpen] = useState(false);
  const [whatIfGuests, setWhatIfGuests] = useState(input.guests);
  const [whatIfBudget, setWhatIfBudget] = useState(input.budget);
  const [mistakesPanelOpen, setMistakesPanelOpen] = useState(true);
  const [debatePanelOpen, setDebatePanelOpen] = useState(false);
  const [expandedMistakes, setExpandedMistakes] = useState<Record<string, boolean>>({});
  const [showRevisionBox, setShowRevisionBox] = useState(false);
  const [revisionStep, setRevisionStep] = useState<PlanStepId>('schedule');
  const [revisionNote, setRevisionNote] = useState('');
  const [copied, setCopied] = useState<'md' | 'invite' | 'vendor' | null>(null);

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

  const inviteDraft = useMemo(
    () => buildGuestInviteDraft(input, approved),
    [input, approved]
  );
  const vendorBrief = useMemo(
    () => buildVendorBriefDraft(input, approved),
    [input, approved]
  );

  const completedTasks = approved.checklist.filter((_, idx) => Boolean(checkedTasks[idx])).length;
  const fixedCount = mistakes.filter((m) => m.status === 'fixed').length;
  const attentionCount = mistakes.filter((m) => m.status === 'needs_human_attention').length;

  const toggleMistake = (id: string) => {
    setExpandedMistakes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const copyText = async (key: 'md' | 'invite' | 'vendor', text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1800);
  };

  const handleCopyMarkdown = async () => {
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
        (c, idx) => `- [${checkedTasks[idx] ? 'x' : ' '}] **${c.due}** ${c.task} _[${c.owner}]_`
      ),
    ].join('\n');

    await copyText('md', md);
  };

  const handleDownloadJson = () => {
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

  // Inline Edit Helpers
  const updateScheduleItem = (idx: number, patch: Partial<ScheduleItem>) => {
    const next = approved.schedule.map((item, i) =>
      i === idx ? { ...item, ...patch } : item
    );
    onUpdateApproved({ ...approved, schedule: next });
  };

  const addScheduleItem = () => {
    const lastEnd = approved.schedule[approved.schedule.length - 1]?.end ?? '17:00';
    onUpdateApproved({
      ...approved,
      schedule: [
        ...approved.schedule,
        { start: lastEnd, end: '23:59', title: 'New session', owner: 'Event Lead' },
      ],
    });
  };

  const removeScheduleItem = (idx: number) => {
    onUpdateApproved({
      ...approved,
      schedule: approved.schedule.filter((_, i) => i !== idx),
    });
  };

  const updateBudgetItem = (idx: number, patch: Partial<BudgetItem>) => {
    const next = approved.budget.map((item, i) =>
      i === idx ? { ...item, ...patch } : item
    );
    onUpdateApproved({ ...approved, budget: next });
  };

  const addBudgetItem = () => {
    onUpdateApproved({
      ...approved,
      budget: [
        ...approved.budget,
        { category: 'Additional Line Item', amount: 0, note: '' },
      ],
    });
  };

  const removeBudgetItem = (idx: number) => {
    onUpdateApproved({
      ...approved,
      budget: approved.budget.filter((_, i) => i !== idx),
    });
  };

  const updateChecklistItem = (idx: number, patch: Partial<ChecklistItem>) => {
    const next = approved.checklist.map((item, i) =>
      i === idx ? { ...item, ...patch } : item
    );
    onUpdateApproved({ ...approved, checklist: next });
  };

  const addChecklistItem = () => {
    onUpdateApproved({
      ...approved,
      checklist: [
        ...approved.checklist,
        { task: 'New preparation task', owner: 'Event Lead', due: input.date },
      ],
    });
  };

  const removeChecklistItem = (idx: number) => {
    onUpdateApproved({
      ...approved,
      checklist: approved.checklist.filter((_, i) => i !== idx),
    });
  };

  const budgetSum = Math.max(
    1,
    approved.budget.reduce((acc, item) => acc + Math.max(0, item.amount), 0)
  );

  return (
    <div className="mx-auto max-w-6xl pb-36 sm:pb-32">
      {/* Page Heading */}
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-orange-600">
              {isFinalApproved ? 'Approved event plan' : 'Draft ready for human approval'}
            </p>
            <span className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-mono text-xs font-bold text-orange-800">
              Health Score: {health.score}/100
            </span>
            {engineMode === 'demo_backup' && (
              <span className="rounded-full border border-stone-300 bg-white px-2.5 py-0.5 text-xs font-medium text-stone-600">
                Demo Mode (Sample Backup Output)
              </span>
            )}
          </div>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
            {input.eventType}
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            {input.date} • {input.guests} guests • ₹{input.budget.toLocaleString('en-IN')}
          </p>
        </div>

        <button
          type="button"
          onClick={onPlanAnother}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 self-start rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 transition hover:border-stone-400 hover:bg-stone-50 sm:self-auto"
        >
          <RotateCcw className="h-4 w-4" />
          Plan another event
        </button>
      </div>

      {/* Flagged Attention Notice */}
      {flaggedSteps.length > 0 && !isFinalApproved && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-orange-300 bg-orange-50 p-4 text-sm text-orange-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-orange-600" />
          <div>
            <p className="font-bold">Needs human attention</p>
            <p className="mt-0.5 text-stone-700">
              The following step(s) reached the 3-round rework limit and need your review:{' '}
              <strong>{flaggedSteps.map((s) => STEP_TITLES[s]).join(', ')}</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Main Content + Mistakes Side Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Tabs & Deliverable Content */}
        <div className="lg:col-span-8">
          <div className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
            {/* Tabs + Edit Toggle */}
            <div className="flex flex-col gap-3 border-b border-stone-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('schedule')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                    activeTab === 'schedule'
                      ? 'bg-orange-600 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <CalendarClock className="h-4 w-4 shrink-0" />
                  <span>Schedule</span>
                  {(flaggedSteps.includes('schedule') || scheduleIssues.length > 0) && (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('budget')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                    activeTab === 'budget'
                      ? 'bg-orange-600 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <PieChart className="h-4 w-4 shrink-0" />
                  <span>Budget</span>
                  {(flaggedSteps.includes('budget') || budgetIssues.length > 0) && (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('checklist')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                    activeTab === 'checklist'
                      ? 'bg-orange-600 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <CheckSquare className="h-4 w-4 shrink-0" />
                  <span>
                    Checklist ({completedTasks}/{approved.checklist.length})
                  </span>
                  {(flaggedSteps.includes('checklist') || checklistIssues.length > 0) && (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('share')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                    activeTab === 'share'
                      ? 'bg-orange-600 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <Send className="h-4 w-4 shrink-0" />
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
                  <Pencil className="h-3.5 w-3.5" />
                  {isEditing ? 'Done editing' : 'Edit plan'}
                </button>
              )}
            </div>

            {/* Tab Body */}
            <div className="mt-6">
              {/* Schedule: Vertical Timeline (or Inline Editor) */}
              {activeTab === 'schedule' && (
                <div>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-stone-500">
                      {approved.schedule.length} scheduled block
                      {approved.schedule.length === 1 ? '' : 's'}
                    </span>
                    <button
                      type="button"
                      onClick={() => downloadEventIcs(input, approved.schedule)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 transition hover:border-orange-600 hover:text-orange-700"
                    >
                      <CalendarPlus className="h-3.5 w-3.5 text-orange-600" />
                      Add to Calendar (.ics)
                    </button>
                  </div>
                  <LiveValidationBox issues={scheduleIssues} />

                  {isEditing && !isFinalApproved ? (
                    <div className="space-y-3">
                      {approved.schedule.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-stone-200 bg-stone-50 p-3.5"
                        >
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <input
                              type="text"
                              value={item.start}
                              onChange={(e) =>
                                updateScheduleItem(idx, { start: e.target.value })
                              }
                              aria-label="Start time"
                              placeholder="09:00"
                              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                            />
                            <input
                              type="text"
                              value={item.end}
                              onChange={(e) =>
                                updateScheduleItem(idx, { end: e.target.value })
                              }
                              aria-label="End time"
                              placeholder="10:00"
                              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                            />
                            <input
                              type="text"
                              value={item.owner}
                              onChange={(e) =>
                                updateScheduleItem(idx, { owner: e.target.value })
                              }
                              aria-label="Owner"
                              placeholder="Owner"
                              className="col-span-2 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                            />
                          </div>
                          <div className="mt-2 flex items-center gap-2">
                            <input
                              type="text"
                              value={item.title}
                              onChange={(e) =>
                                updateScheduleItem(idx, { title: e.target.value })
                              }
                              aria-label="Session title"
                              placeholder="Session title"
                              className="flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-medium text-stone-900 focus:border-orange-600 focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label="Remove block"
                              onClick={() => removeScheduleItem(idx)}
                              className="rounded-lg border border-stone-200 bg-white p-2 text-stone-500 hover:text-stone-900"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={addScheduleItem}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-2 text-xs font-bold text-stone-700 hover:border-orange-600 hover:text-orange-700"
                      >
                        <Plus className="h-4 w-4" />
                        Add time block
                      </button>
                    </div>
                  ) : (
                    <div className="relative pl-6 sm:pl-8">
                      <div className="absolute top-2 bottom-2 left-2.5 w-px bg-stone-200 sm:left-3.5" />
                      <div className="space-y-6">
                        {approved.schedule.map((item, idx) => {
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
                                <h4 className="mt-2 text-base font-bold text-stone-900">
                                  {item.title}
                                </h4>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Budget: Donut Chart + What-If Scaler + Amounts in ₹ */}
              {activeTab === 'budget' && (
                <div className="space-y-6">
                  <LiveValidationBox issues={budgetIssues} />

                  {/* What-If Budget & Guest Scaler */}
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
                        <SlidersHorizontal className="h-4 w-4 text-orange-600" />
                        <span className="text-sm font-bold text-stone-900">
                          What-If Guest &amp; Budget Simulator
                        </span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-stone-600">
                        ~₹
                        {Math.round(
                          input.budget / Math.max(1, input.guests)
                        ).toLocaleString('en-IN')}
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
                              {Math.round(
                                whatIfBudget / Math.max(1, whatIfGuests)
                              ).toLocaleString('en-IN')}
                              /guest
                            </strong>
                          </div>
                          {!isFinalApproved && (
                            <button
                              type="button"
                              onClick={() => {
                                const scaled = scaleBudgetItems(
                                  approved.budget,
                                  whatIfBudget
                                );
                                onApplyWhatIfScale(whatIfGuests, whatIfBudget, scaled);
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

                  <BudgetDonutChart items={approved.budget} totalBudget={input.budget} />

                  {isEditing && !isFinalApproved ? (
                    <div className="space-y-3">
                      {approved.budget.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-stone-200 bg-stone-50 p-3.5"
                        >
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <input
                              type="text"
                              value={item.category}
                              onChange={(e) =>
                                updateBudgetItem(idx, { category: e.target.value })
                              }
                              aria-label="Category"
                              placeholder="Category"
                              className="sm:col-span-2 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-stone-900 focus:border-orange-600 focus:outline-none"
                            />
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                value={item.amount}
                                onChange={(e) =>
                                  updateBudgetItem(idx, {
                                    amount: Number(e.target.value) || 0,
                                  })
                                }
                                aria-label="Amount INR"
                                className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                              />
                              <button
                                type="button"
                                aria-label="Remove budget item"
                                onClick={() => removeBudgetItem(idx)}
                                className="rounded-lg border border-stone-200 bg-white p-2 text-stone-500 hover:text-stone-900"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                          <input
                            type="text"
                            value={item.note}
                            onChange={(e) =>
                              updateBudgetItem(idx, { note: e.target.value })
                            }
                            aria-label="Budget note"
                            placeholder="Allocation note"
                            className="mt-2 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-700 focus:border-orange-600 focus:outline-none"
                          />
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={addBudgetItem}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-2 text-xs font-bold text-stone-700 hover:border-orange-600 hover:text-orange-700"
                      >
                        <Plus className="h-4 w-4" />
                        Add budget category
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {approved.budget.map((item, idx) => {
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
                                  backgroundColor:
                                    DONUT_COLORS[idx % DONUT_COLORS.length],
                                }}
                              />
                              <div>
                                <h4 className="text-sm font-bold text-stone-900">
                                  {item.category}
                                </h4>
                                <p className="mt-0.5 text-sm leading-relaxed text-stone-600">
                                  {item.note}
                                </p>
                              </div>
                            </div>
                            <div className="shrink-0 pl-6 sm:pl-0 sm:text-right">
                              <div className="font-mono text-sm font-bold text-stone-900">
                                ₹{item.amount.toLocaleString('en-IN')}
                              </div>
                              <div className="font-mono text-xs text-stone-500">
                                {pct}%
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Checklist: Tickable List (with Inline Editor) */}
              {activeTab === 'checklist' && (
                <div>
                  <LiveValidationBox issues={checklistIssues} />

                  {isEditing && !isFinalApproved ? (
                    <div className="space-y-3">
                      {approved.checklist.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-stone-200 bg-stone-50 p-3.5"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={item.task}
                              onChange={(e) =>
                                updateChecklistItem(idx, { task: e.target.value })
                              }
                              aria-label="Task"
                              placeholder="Task description"
                              className="flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-medium text-stone-900 focus:border-orange-600 focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label="Remove task"
                              onClick={() => removeChecklistItem(idx)}
                              className="rounded-lg border border-stone-200 bg-white p-2 text-stone-500 hover:text-stone-900"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              value={item.owner}
                              onChange={(e) =>
                                updateChecklistItem(idx, { owner: e.target.value })
                              }
                              aria-label="Task owner"
                              placeholder="Owner"
                              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                            />
                            <input
                              type="date"
                              value={item.due}
                              onChange={(e) =>
                                updateChecklistItem(idx, { due: e.target.value })
                              }
                              aria-label="Due date"
                              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
                            />
                          </div>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={addChecklistItem}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-2 text-xs font-bold text-stone-700 hover:border-orange-600 hover:text-orange-700"
                      >
                        <Plus className="h-4 w-4" />
                        Add task
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {approved.checklist.map((item, idx) => {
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
                                      ? 'text-stone-400 line-through'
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
              )}

              {/* Share / Invites & Vendor Brief Tab */}
              {activeTab === 'share' && (
                <div className="space-y-6">
                  {/* Guest Invitation Card */}
                  <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:p-5">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                      <div>
                        <h4 className="text-base font-bold text-stone-900">
                          Guest Invitation Draft
                        </h4>
                        <p className="text-xs text-stone-600">
                          Ready to send via WhatsApp or email
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void copyText('invite', inviteDraft.body)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                        >
                          {copied === 'invite' ? (
                            <Check className="h-3.5 w-3.5 text-orange-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copied === 'invite' ? 'Copied' : 'Copy invite'}
                        </button>
                        <a
                          href={`mailto:?subject=${encodeURIComponent(
                            inviteDraft.subject
                          )}&body=${encodeURIComponent(inviteDraft.body)}`}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          Email
                        </a>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(inviteDraft.body)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          WhatsApp
                        </a>
                      </div>
                    </div>

                    <pre className="mt-4 whitespace-pre-wrap rounded-xl border border-stone-200 bg-white p-4 font-sans text-sm leading-relaxed text-stone-800">
                      {inviteDraft.body}
                    </pre>
                  </div>

                  {/* Vendor & Ops Brief Card */}
                  <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:p-5">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                      <div>
                        <h4 className="text-base font-bold text-stone-900">
                          Vendor &amp; Operations Brief
                        </h4>
                        <p className="text-xs text-stone-600">
                          Shareable summary of site timings and INR budget allocations
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText('vendor', vendorBrief)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 self-start rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 sm:self-auto"
                      >
                        {copied === 'vendor' ? (
                          <Check className="h-3.5 w-3.5 text-orange-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copied === 'vendor' ? 'Copied' : 'Copy brief'}
                      </button>
                    </div>

                    <pre className="mt-4 whitespace-pre-wrap rounded-xl border border-stone-200 bg-white p-4 font-mono text-xs leading-relaxed text-stone-800">
                      {vendorBrief}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Side Panel: Mistakes Caught + Debate Transcript */}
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
                  <ChevronDown className="h-4 w-4 text-stone-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-stone-500" />
                )}
                <AlertOctagon className="h-4 w-4 text-orange-600" />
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
                    <ShieldCheck className="mx-auto mb-2 h-5 w-5 text-stone-400" />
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
                                <ChevronDown className="h-4 w-4 shrink-0 text-stone-500" />
                              ) : (
                                <ChevronRight className="h-4 w-4 shrink-0 text-stone-500" />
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
                                <AlertTriangle className="h-3 w-3" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" />
                              )}
                              {isFlagged ? 'Flagged' : entry.status === 'fixed' ? 'Fixed' : 'Minor'}
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="border-t border-stone-200 bg-white px-3.5 py-3 text-sm">
                              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                                <span className="rounded bg-stone-100 px-2 py-0.5 font-semibold text-stone-700">
                                  {entry.source === 'code_checks' ? 'Code Check' : "Devil's Advocate"}
                                </span>
                                <span className="rounded bg-orange-50 px-2 py-0.5 font-semibold uppercase text-orange-800">
                                  {entry.severity}
                                </span>
                              </div>
                              <p className="leading-relaxed text-stone-800">
                                <strong className="font-semibold text-stone-900">Problem:</strong>{' '}
                                {entry.problem}
                              </p>
                              <p className="mt-1.5 leading-relaxed text-stone-700">
                                <strong className="font-semibold text-orange-700">Fix:</strong>{' '}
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

          {/* Collapsible Agent Debate Transcript */}
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <button
              type="button"
              aria-expanded={debatePanelOpen}
              onClick={() => setDebatePanelOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <div className="flex items-center gap-2">
                {debatePanelOpen ? (
                  <ChevronDown className="h-4 w-4 text-stone-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-stone-500" />
                )}
                <MessagesSquare className="h-4 w-4 text-orange-600" />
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
                      <span className="font-mono text-stone-500">{ev.time}</span>
                    </div>
                    <p className="mt-1 leading-relaxed text-stone-700">{ev.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Fixed Bottom Approve Bar */}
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
                    <MessageSquarePlus className="h-4 w-4" />
                    Request revision
                  </button>
                  <button
                    type="button"
                    disabled={totalLiveErrors > 0}
                    onClick={() => {
                      setIsEditing(false);
                      onApprove();
                    }}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-6 py-2 text-sm font-bold text-white transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-600"
                  >
                    <CheckCircle2 className="h-4 w-4" />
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
                    setIsEditing(false);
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
                    placeholder="Comment for the chosen step (re-checks later steps automatically)..."
                    className="min-h-[42px] flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-orange-600 focus:outline-none"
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
                <CheckCircle2 className="h-5 w-5 shrink-0 text-orange-600" />
                <div>
                  <p className="text-sm font-bold text-stone-900">Plan approved &amp; saved</p>
                  <p className="text-xs text-stone-600">
                    Ready to export or share for {input.eventType}.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 sm:flex-initial"
                >
                  {copied === 'md' ? (
                    <Check className="h-4 w-4 text-orange-600" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  {copied === 'md' ? 'Copied' : 'Markdown'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 sm:flex-initial"
                >
                  <Download className="h-4 w-4" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => downloadEventIcs(input, approved.schedule)}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 sm:flex-initial"
                >
                  <CalendarPlus className="h-4 w-4" />
                  .ics
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadEventPlanPdf({
                      input,
                      approved,
                      mistakes,
                      health,
                      engineMode,
                      checkedTasks,
                    })
                  }
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-orange-700 sm:flex-initial"
                >
                  <FileDown className="h-4 w-4" />
                  Download PDF
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
