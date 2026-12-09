import { Fragment } from 'react';
import {
  BrainCircuit,
  Hammer,
  ShieldAlert,
  ArrowRight,
  ArrowDown,
  Loader2,
  CheckCircle2,
  Square,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react';
import { AGENT_PROMPTS, STEP_TITLES } from '../engine/prompts';
import type {
  AgentRole,
  EngineActor,
  EngineEvent,
  EngineMode,
  EventInput,
  HealthScoreState,
  StepProgress,
} from '../engine/types';

interface WorkingScreenProps {
  input: EventInput;
  engineMode: EngineMode;
  activeAgent: AgentRole | null;
  agentMessages: Record<AgentRole, string>;
  steps: StepProgress[];
  events: EngineEvent[];
  health: HealthScoreState;
  isRunning: boolean;
  onAbort: () => void;
}

type CardStatus = 'Idle' | 'Working' | 'Done';

const ROLE_ICON: Record<AgentRole, typeof BrainCircuit> = {
  mastermind: BrainCircuit,
  workhorse: Hammer,
  devils_advocate: ShieldAlert,
};

const ACTOR_LABEL: Record<EngineActor, string> = {
  mastermind: 'The Mastermind',
  workhorse: 'The Workhorse',
  devils_advocate: "Devil's Advocate",
  code_checks: 'Code Checks',
  human: 'You',
  system: 'System',
};

function getCardStatus(
  role: AgentRole,
  activeAgent: AgentRole | null,
  steps: StepProgress[],
  isRunning: boolean
): CardStatus {
  if (activeAgent === role) return 'Working';
  if (!isRunning && steps.length > 0) return 'Done';
  if (isRunning) {
    if (role === 'mastermind' && steps.length > 0) return 'Done';
    if (
      role === 'workhorse' &&
      steps.length > 0 &&
      steps.every((s) => s.status === 'passed' || s.status === 'flagged')
    ) {
      return 'Done';
    }
  }
  return 'Idle';
}

export function WorkingScreen({
  input,
  engineMode,
  activeAgent,
  agentMessages,
  steps,
  events,
  health,
  isRunning,
  onAbort,
}: WorkingScreenProps): React.JSX.Element {
  const roles: AgentRole[] = ['mastermind', 'workhorse', 'devils_advocate'];

  return (
    <div className="mx-auto max-w-5xl space-y-6 py-2 sm:py-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-orange-600">
            {engineMode === 'demo_backup'
              ? 'Demo Mode (Sample Backup) • Agents at work'
              : 'Live AI Mode • Agents at work'}
          </p>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
            Planning {input.eventType}
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            {input.guests} guests • ₹{input.budget.toLocaleString('en-IN')} •{' '}
            {input.date}
          </p>
        </div>

        <button
          type="button"
          onClick={onAbort}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 self-start rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 transition hover:border-stone-400 hover:bg-stone-50 sm:self-auto"
        >
          <Square className="h-3.5 w-3.5 fill-current" />
          Cancel run
        </button>
      </div>

      {/* Live Plan Health Score */}
      <div
        aria-live="polite"
        className="rounded-2xl border border-stone-200 bg-white p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Plan Health Score
            </span>
            <p className="mt-0.5 text-sm font-medium text-stone-700">{health.reason}</p>
          </div>
          <div className="flex items-center gap-2.5">
            {health.delta !== 0 && (
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                  health.delta > 0
                    ? 'bg-orange-100 text-orange-800'
                    : 'bg-stone-200 text-stone-700'
                }`}
              >
                {health.delta > 0 ? `+${health.delta}` : health.delta}
              </span>
            )}
            <span className="font-mono text-2xl font-extrabold text-stone-900">
              {health.score}
              <span className="text-sm font-semibold text-stone-500">/100</span>
            </span>
          </div>
        </div>
        <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-stone-100">
          <div
            className="h-full rounded-full bg-orange-600 transition-all duration-300"
            style={{ width: `${health.score}%` }}
          />
        </div>
      </div>

      {/* Three Agents in a Horizontal Row Connected by Arrows */}
      <div className="flex flex-col items-stretch gap-3 md:flex-row md:items-center">
        {roles.map((role, index) => {
          const spec = AGENT_PROMPTS[role];
          const Icon = ROLE_ICON[role];
          const cardStatus = getCardStatus(role, activeAgent, steps, isRunning);
          const isWorking = cardStatus === 'Working';
          const isDone = cardStatus === 'Done';

          return (
            <Fragment key={role}>
              <div
                className={`flex-1 rounded-2xl border p-5 transition-colors ${
                  isWorking
                    ? 'border-2 border-orange-600 bg-orange-50/50'
                    : 'border-stone-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                        isWorking
                          ? 'border-orange-200 bg-orange-600 text-white'
                          : 'border-stone-200 bg-stone-50 text-stone-700'
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-stone-900">{spec.name}</h3>
                      <p className="text-xs text-stone-500">{spec.tagline}</p>
                    </div>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                      isWorking
                        ? 'border-orange-300 bg-orange-100 text-orange-800'
                        : isDone
                          ? 'border-stone-300 bg-stone-100 text-stone-800'
                          : 'border-stone-200 bg-stone-50 text-stone-500'
                    }`}
                  >
                    {isWorking && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" />
                    )}
                    {isDone && <CheckCircle2 className="h-3.5 w-3.5 text-stone-700" />}
                    {cardStatus}
                  </span>
                </div>

                <p className="mt-3.5 rounded-xl border border-stone-200/80 bg-stone-50 px-3.5 py-2.5 text-sm leading-relaxed text-stone-700">
                  {agentMessages[role]}
                </p>
              </div>

              {index < roles.length - 1 && (
                <div className="flex items-center justify-center py-0.5 text-stone-400 md:px-1">
                  <ArrowRight className="hidden h-5 w-5 md:block" />
                  <ArrowDown className="h-5 w-5 md:hidden" />
                </div>
              )}
            </Fragment>
          );
        })}
      </div>

      {/* Step Progress */}
      {steps.length > 0 && (
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Step progress (max 3 rework rounds per step)
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {steps.map((step, idx) => {
              const activeStep = step.status === 'working' || step.status === 'rework';
              return (
                <div
                  key={step.id}
                  className={`rounded-xl border px-3.5 py-3 ${
                    activeStep
                      ? 'border-orange-600 bg-orange-50/40'
                      : 'border-stone-200 bg-stone-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-stone-900">
                      {idx + 1}. {step.title}
                    </span>
                    <span className="font-mono text-xs font-semibold text-stone-600">
                      {step.round > 0
                        ? `R${step.round}/${step.maxRounds}`
                        : `0/${step.maxRounds}`}
                    </span>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-stone-600">
                    {step.status === 'passed' && (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-orange-600" />
                        Passed checks &amp; review
                      </>
                    )}
                    {step.status === 'flagged' && (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5 text-orange-600" />
                        Needs human attention
                      </>
                    )}
                    {step.status === 'working' && 'Drafting & checking...'}
                    {step.status === 'rework' && 'Reworking flagged issues...'}
                    {step.status === 'pending' && 'Queued by Mastermind'}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Agent Debate Chat Feed */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between border-b border-stone-100 pb-3">
          <div>
            <h3 className="text-sm font-bold text-stone-900">Live Agent Debate</h3>
            <p className="text-xs text-stone-500">
              Watch Devil&apos;s Advocate challenge drafts and Workhorse respond with
              fixes
            </p>
          </div>
          <span className="font-mono text-xs text-stone-500">
            {events.length} message{events.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="max-h-88 space-y-3 overflow-y-auto pr-1">
          {events.map((ev, idx) => {
            const RoleIcon =
              ev.agent === 'mastermind' ||
              ev.agent === 'workhorse' ||
              ev.agent === 'devils_advocate'
                ? ROLE_ICON[ev.agent]
                : ev.agent === 'code_checks'
                  ? ShieldCheck
                  : null;
            const isChallenge =
              ev.status === 'rework' && ev.agent === 'devils_advocate';
            const isFixReply = ev.status === 'rework' && ev.agent === 'workhorse';
            const isVerified = ev.status === 'passed' && ev.agent === 'devils_advocate';

            const tagLabel = isChallenge
              ? 'Challenge'
              : isFixReply
                ? 'Fix'
                : isVerified
                  ? 'Verified'
                  : ev.status === 'flagged'
                    ? 'Flagged'
                    : null;

            return (
              <div
                key={`${ev.time}-${idx}`}
                className={`flex items-start gap-3 rounded-xl border p-3.5 ${
                  isChallenge || ev.status === 'flagged'
                    ? 'border-orange-300 bg-orange-50/50'
                    : isFixReply
                      ? 'ml-0 border-stone-300 bg-stone-50 sm:ml-6'
                      : 'border-stone-200 bg-stone-50/70'
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                    isChallenge || ev.status === 'flagged'
                      ? 'border-orange-300 bg-orange-600 text-white'
                      : 'border-stone-200 bg-white text-stone-700'
                  }`}
                >
                  {RoleIcon ? (
                    <RoleIcon className="h-4 w-4" />
                  ) : (
                    ACTOR_LABEL[ev.agent][0]
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-stone-900">
                        {ACTOR_LABEL[ev.agent]}
                      </span>
                      {ev.step && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-stone-600">
                          {STEP_TITLES[ev.step]} {ev.round > 0 ? `R${ev.round}` : ''}
                        </span>
                      )}
                      {tagLabel && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            isChallenge || ev.status === 'flagged'
                              ? 'bg-orange-100 text-orange-800'
                              : 'bg-stone-200 text-stone-800'
                          }`}
                        >
                          {tagLabel}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-xs text-stone-500">{ev.time}</span>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-stone-800">
                    {ev.message}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
export default WorkingScreen;
