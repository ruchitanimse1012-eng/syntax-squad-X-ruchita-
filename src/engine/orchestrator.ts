import { buildCacheKey, TtlCache } from '../lib/cache';
import { computeHealthScore } from '../lib/plan-math';
import {
  BudgetOutputSchema,
  ChecklistOutputSchema,
  DevilsAdvocateOutputSchema,
  MastermindOutputSchema,
  runCodeChecks,
  ScheduleOutputSchema,
  validateEventInput,
} from '../lib/validators';
import {
  backupDevilsAdvocate,
  backupMastermind,
  backupWorkhorse,
} from './backupEngine';
import {
  AGENT_PROMPTS,
  getWorkhorseSchemaForStep,
  MAX_REWORK_ROUNDS,
  STEP_ORDER,
  STEP_TITLES,
} from './prompts';
import { AllProvidersFailedError, callAgentJson } from './serverClient';
import type {
  ApprovedOutputs,
  BudgetItem,
  ChecklistItem,
  DevilsAdvocateOutput,
  EngineConfig,
  EngineEvent,
  EngineRunResult,
  EventInput,
  HealthScoreState,
  MastermindOutput,
  MastermindStep,
  MistakeLogEntry,
  PlanStepId,
  ReviewIssue,
  ScheduleItem,
  StepProgress,
} from './types';

const DEMO_PAUSE_MS = 320;
const FALLBACK_PAUSE_MS = 200;
const MASTERMIND_MAX_TOKENS = 600;
const WORKHORSE_MAX_TOKENS = 1200;
const DEVIL_MAX_TOKENS = 600;

const workflowCache = new TtlCache<EngineRunResult>();

/** Clears the in-memory workflow cache. */
export function clearWorkflowCache(): void {
  workflowCache.clear();
}

export interface OrchestratorHooks {
  onEvent: (event: EngineEvent) => void;
  onStepsProgress: (steps: StepProgress[]) => void;
  onMistakesChange: (mistakes: MistakeLogEntry[]) => void;
  onApprovedPartial: (approved: ApprovedOutputs) => void;
  onHealthChange?: (health: HealthScoreState) => void;
}

function nowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function pause(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function summarizeDraftForDebate(
  stepId: PlanStepId,
  output: ScheduleItem[] | BudgetItem[] | ChecklistItem[]
): string {
  if (stepId === 'schedule') {
    const items = output as ScheduleItem[];
    const first = items[0]?.start ?? '09:00';
    const last = items[items.length - 1]?.end ?? '17:00';
    return `${items.length} blocks (${first} to ${last})`;
  }
  if (stepId === 'budget') {
    const items = output as BudgetItem[];
    const sum = items.reduce((acc, i) => acc + i.amount, 0);
    return `${items.length} categories totaling ₹${sum.toLocaleString('en-IN')}`;
  }
  const items = output as ChecklistItem[];
  return `${items.length} tasks with owners and due dates`;
}

function normalizeMastermind(
  raw: MastermindOutput | undefined,
  input: EventInput
): MastermindOutput {
  const fallback = backupMastermind(input);
  const rawSteps = Array.isArray(raw?.steps) ? raw.steps : [];

  return {
    steps: STEP_ORDER.map((id, idx) => {
      const found = rawSteps.find((s) => s.id === id) ?? rawSteps[idx];
      const fallbackStep = fallback.steps[idx];
      return {
        id,
        instruction: found?.instruction?.trim() || fallbackStep.instruction,
        rules:
          Array.isArray(found?.rules) && found.rules.length >= 1
            ? found.rules.slice(0, 5)
            : fallbackStep.rules,
      };
    }),
  };
}

async function runMastermind(
  input: EventInput,
  config: EngineConfig,
  onFallback: (msg: string) => void,
  signal?: AbortSignal
): Promise<{ output: MastermindOutput; usedFallback: boolean }> {
  if (config.mode === 'demo_backup') {
    await pause(DEMO_PAUSE_MS, signal);
    return { output: backupMastermind(input), usedFallback: false };
  }

  try {
    const res = await callAgentJson(
      config,
      AGENT_PROMPTS.mastermind.systemPrompt,
      JSON.stringify({ input }),
      MastermindOutputSchema,
      {
        maxOutputTokens: MASTERMIND_MAX_TOKENS,
        signal,
        onProviderFallback: (from, to, reason) =>
          onFallback(
            `Primary provider (${from}) failed (${reason}) — switching to ${to} backup...`
          ),
      }
    );
    return { output: normalizeMastermind(res, input), usedFallback: false };
  } catch (err) {
    if (err instanceof AllProvidersFailedError) {
      onFallback(
        'All live AI providers failed — using Offline Sample Backup for Mastermind.'
      );
      await pause(FALLBACK_PAUSE_MS, signal);
      return { output: backupMastermind(input), usedFallback: true };
    }
    throw err;
  }
}

async function runWorkhorse(
  step: MastermindStep,
  input: EventInput,
  approved: ApprovedOutputs,
  issues: ReviewIssue[],
  round: number,
  config: EngineConfig,
  onFallback: (msg: string) => void,
  signal?: AbortSignal
): Promise<{
  items: ScheduleItem[] | BudgetItem[] | ChecklistItem[];
  usedFallback: boolean;
}> {
  if (config.mode === 'demo_backup') {
    await pause(DEMO_PAUSE_MS, signal);
    return {
      items: backupWorkhorse(step, input, approved, issues, round),
      usedFallback: false,
    };
  }

  const payload = JSON.stringify({
    step,
    input,
    earlierApprovedOutputs: approved,
    issuesToFix: issues,
    requiredOutputSchema: getWorkhorseSchemaForStep(step.id),
  });

  const opts = {
    maxOutputTokens: WORKHORSE_MAX_TOKENS,
    signal,
    onProviderFallback: (from: string, to: string, reason: string) =>
      onFallback(
        `Primary provider (${from}) failed (${reason}) — switching to ${to} backup...`
      ),
  };

  try {
    if (step.id === 'schedule') {
      const res = await callAgentJson(
        config,
        AGENT_PROMPTS.workhorse.systemPrompt,
        payload,
        ScheduleOutputSchema,
        opts
      );
      return { items: res.items, usedFallback: false };
    }
    if (step.id === 'budget') {
      const res = await callAgentJson(
        config,
        AGENT_PROMPTS.workhorse.systemPrompt,
        payload,
        BudgetOutputSchema,
        opts
      );
      return { items: res.items, usedFallback: false };
    }
    const res = await callAgentJson(
      config,
      AGENT_PROMPTS.workhorse.systemPrompt,
      payload,
      ChecklistOutputSchema,
      opts
    );
    return { items: res.items, usedFallback: false };
  } catch (err) {
    if (err instanceof AllProvidersFailedError) {
      onFallback(
        `All live AI providers failed — using Offline Sample Backup for ${STEP_TITLES[step.id]}.`
      );
      await pause(FALLBACK_PAUSE_MS, signal);
      return {
        items: backupWorkhorse(step, input, approved, issues, round),
        usedFallback: true,
      };
    }
    throw err;
  }
}

async function runDevilsAdvocate(
  step: MastermindStep,
  input: EventInput,
  output: unknown,
  approved: ApprovedOutputs,
  round: number,
  config: EngineConfig,
  onFallback: (msg: string) => void,
  signal?: AbortSignal
): Promise<{ result: DevilsAdvocateOutput; usedFallback: boolean }> {
  if (config.mode === 'demo_backup') {
    await pause(DEMO_PAUSE_MS, signal);
    return {
      result: backupDevilsAdvocate(
        step.id,
        input,
        output,
        round,
        config.simulateMaxRoundsHit
      ),
      usedFallback: false,
    };
  }

  try {
    const res = await callAgentJson(
      config,
      AGENT_PROMPTS.devils_advocate.systemPrompt,
      JSON.stringify({
        step,
        input,
        earlierApprovedOutputs: approved,
        workhorseOutput: output,
      }),
      DevilsAdvocateOutputSchema,
      {
        maxOutputTokens: DEVIL_MAX_TOKENS,
        signal,
        onProviderFallback: (from, to, reason) =>
          onFallback(
            `Primary provider (${from}) failed (${reason}) — switching to ${to} backup...`
          ),
      }
    );
    return { result: res, usedFallback: false };
  } catch (err) {
    if (err instanceof AllProvidersFailedError) {
      onFallback(
        `All live AI providers failed — using Offline Sample Backup for Devil's Advocate.`
      );
      await pause(FALLBACK_PAUSE_MS, signal);
      return {
        result: backupDevilsAdvocate(
          step.id,
          input,
          output,
          round,
          config.simulateMaxRoundsHit
        ),
        usedFallback: true,
      };
    }
    throw err;
  }
}

function hasBlockingIssues(issues: ReviewIssue[]): boolean {
  return issues.some((i) => i.severity === 'critical' || i.severity === 'major');
}

async function reviewStepOutput(
  step: MastermindStep,
  input: EventInput,
  output: ScheduleItem[] | BudgetItem[] | ChecklistItem[],
  approved: ApprovedOutputs,
  round: number,
  config: EngineConfig,
  emit: (event: EngineEvent) => void,
  onFallback: (msg: string) => void,
  signal?: AbortSignal
): Promise<{
  codeIssues: ReviewIssue[];
  devilIssues: ReviewIssue[];
  allIssues: ReviewIssue[];
  passed: boolean;
  usedFallback: boolean;
}> {
  emit({
    agent: 'code_checks',
    step: step.id,
    round,
    status: 'working',
    message: `Running deterministic code checks on ${STEP_TITLES[step.id]}...`,
    time: nowTime(),
  });

  const codeIssues = runCodeChecks(step.id, output, input);

  emit({
    agent: 'devils_advocate',
    step: step.id,
    round,
    status: 'working',
    message: `Devil's Advocate reviewing ${STEP_TITLES[step.id]} (Round ${round}/${MAX_REWORK_ROUNDS})...`,
    time: nowTime(),
  });

  const { result: devilResult, usedFallback } = await runDevilsAdvocate(
    step,
    input,
    output,
    approved,
    round,
    config,
    onFallback,
    signal
  );

  const allIssues = [...codeIssues, ...devilResult.issues];
  const passed =
    !hasBlockingIssues(allIssues) &&
    (devilResult.verdict === 'pass' || devilResult.issues.length === 0);

  return {
    codeIssues,
    devilIssues: devilResult.issues,
    allIssues,
    passed,
    usedFallback,
  };
}

function appendLoggedIssues(
  mistakes: MistakeLogEntry[],
  step: MastermindStep,
  round: number,
  codeIssues: ReviewIssue[],
  devilIssues: ReviewIssue[]
): MistakeLogEntry[] {
  const next = [...mistakes];
  for (const issue of codeIssues) {
    next.push({
      id: makeId('err'),
      stepId: step.id,
      stepTitle: STEP_TITLES[step.id],
      round,
      source: 'code_checks',
      severity: issue.severity,
      problem: issue.problem,
      fix: issue.fix,
      status: 'open',
    });
  }
  for (const issue of devilIssues) {
    next.push({
      id: makeId('err'),
      stepId: step.id,
      stepTitle: STEP_TITLES[step.id],
      round,
      source: 'devils_advocate',
      severity: issue.severity,
      problem: issue.problem,
      fix: issue.fix,
      status: 'open',
    });
  }
  return next;
}

function assignStepOutput(
  approved: ApprovedOutputs,
  stepId: PlanStepId,
  items: ScheduleItem[] | BudgetItem[] | ChecklistItem[]
): void {
  if (stepId === 'schedule') approved.schedule = items as ScheduleItem[];
  if (stepId === 'budget') approved.budget = items as BudgetItem[];
  if (stepId === 'checklist') approved.checklist = items as ChecklistItem[];
}

async function runStepReworkLoop(ctx: {
  step: MastermindStep;
  input: EventInput;
  config: EngineConfig;
  approved: ApprovedOutputs;
  initialIssues: ReviewIssue[];
  mistakes: MistakeLogEntry[];
  updateProgress: (stepId: PlanStepId, patch: Partial<StepProgress>) => void;
  emitHealth: (reason: string) => HealthScoreState;
  emit: (event: EngineEvent) => void;
  onFallback: (msg: string) => void;
  onMistakesChange: (mistakes: MistakeLogEntry[]) => void;
  onApprovedPartial: (approved: ApprovedOutputs) => void;
  signal?: AbortSignal;
}): Promise<{
  mistakes: MistakeLogEntry[];
  approvedStep: boolean;
  usedFallback: boolean;
  health: HealthScoreState;
}> {
  let issues = [...ctx.initialIssues];
  let mistakes = [...ctx.mistakes];
  let usedFallback = false;
  let stepApproved = false;
  let health = ctx.emitHealth(`Starting ${STEP_TITLES[ctx.step.id]}`);

  for (let round = 1; round <= MAX_REWORK_ROUNDS; round++) {
    if (ctx.signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const isRework = round > 1 || ctx.initialIssues.length > 0;
    ctx.updateProgress(ctx.step.id, {
      round,
      status: isRework ? 'rework' : 'working',
    });

    ctx.emit({
      agent: 'workhorse',
      step: ctx.step.id,
      round,
      status: isRework ? 'rework' : 'working',
      message:
        issues.length === 0
          ? `Drafting ${STEP_TITLES[ctx.step.id]} now (Round ${round}/${MAX_REWORK_ROUNDS})...`
          : `Got it — fixing ${issues.length} issue(s) on ${STEP_TITLES[ctx.step.id]}: ${issues.map((i) => i.fix).join(' ')}`,
      time: nowTime(),
    });

    const workRes = await runWorkhorse(
      ctx.step,
      ctx.input,
      ctx.approved,
      issues,
      round,
      ctx.config,
      ctx.onFallback,
      ctx.signal
    );
    if (workRes.usedFallback) usedFallback = true;

    assignStepOutput(ctx.approved, ctx.step.id, workRes.items);
    ctx.onApprovedPartial({ ...ctx.approved });

    ctx.emit({
      agent: 'workhorse',
      step: ctx.step.id,
      round,
      status: 'working',
      message: `Submitted ${STEP_TITLES[ctx.step.id]} v${round}: ${summarizeDraftForDebate(ctx.step.id, workRes.items)}. Ready for review.`,
      time: nowTime(),
    });

    const review = await reviewStepOutput(
      ctx.step,
      ctx.input,
      workRes.items,
      ctx.approved,
      round,
      ctx.config,
      ctx.emit,
      ctx.onFallback,
      ctx.signal
    );
    if (review.usedFallback) usedFallback = true;

    mistakes = appendLoggedIssues(
      mistakes,
      ctx.step,
      round,
      review.codeIssues,
      review.devilIssues
    );
    ctx.onMistakesChange(mistakes);

    if (review.passed) {
      const hadEarlierOpen = mistakes.some(
        (m) => m.stepId === ctx.step.id && m.status === 'open'
      );
      mistakes = mistakes.map((m) =>
        m.stepId === ctx.step.id && m.status === 'open' ? { ...m, status: 'fixed' } : m
      );
      ctx.onMistakesChange(mistakes);

      ctx.updateProgress(ctx.step.id, {
        status: 'passed',
        needsHumanAttention: false,
      });
      health = ctx.emitHealth(
        hadEarlierOpen
          ? `Fixes verified on ${STEP_TITLES[ctx.step.id]}`
          : `${STEP_TITLES[ctx.step.id]} passed first-pass audit`
      );

      ctx.emit({
        agent: 'devils_advocate',
        step: ctx.step.id,
        round,
        status: 'passed',
        message: hadEarlierOpen
          ? `Verified — all fixes look solid on ${STEP_TITLES[ctx.step.id]}! Plan Health Score is now ${health.score}/100.`
          : `${STEP_TITLES[ctx.step.id]} passed all code checks and risk review with no blocking issues.`,
        time: nowTime(),
      });
      stepApproved = true;
      break;
    }

    health = ctx.emitHealth(
      `Found ${review.allIssues.length} issue(s) in ${STEP_TITLES[ctx.step.id]}`
    );
    issues = review.allIssues;

    if (round < MAX_REWORK_ROUNDS) {
      ctx.emit({
        agent: 'devils_advocate',
        step: ctx.step.id,
        round,
        status: 'rework',
        message: `Hold on — I found ${review.allIssues.length} problem(s) in ${STEP_TITLES[ctx.step.id]}: ${review.allIssues.map((i, idx) => `(${idx + 1}) ${i.problem}`).join(' ')} Send it back for rework.`,
        time: nowTime(),
      });
    }
  }

  if (!stepApproved) {
    mistakes = mistakes.map((m) =>
      m.stepId === ctx.step.id && m.status === 'open'
        ? { ...m, status: 'needs_human_attention' }
        : m
    );
    ctx.onMistakesChange(mistakes);
    ctx.updateProgress(ctx.step.id, {
      status: 'flagged',
      needsHumanAttention: true,
    });
    health = ctx.emitHealth(`${STEP_TITLES[ctx.step.id]} flagged for human attention`);

    ctx.emit({
      agent: 'devils_advocate',
      step: ctx.step.id,
      round: MAX_REWORK_ROUNDS,
      status: 'flagged',
      message: `${STEP_TITLES[ctx.step.id]} reached max ${MAX_REWORK_ROUNDS} rework rounds and is flagged: needs human attention.`,
      time: nowTime(),
    });
  }

  return { mistakes, approvedStep: stepApproved, usedFallback, health };
}

/**
 * Runs the full Mastermind -> Workhorse -> Code Checks -> Devil's Advocate
 * workflow (with TTL caching and max 3 rework rounds per step).
 */
export async function runEngineWorkflow(
  input: EventInput,
  config: EngineConfig,
  hooks: OrchestratorHooks,
  signal?: AbortSignal
): Promise<EngineRunResult> {
  validateEventInput(input);

  const cacheKey = buildCacheKey({ input, config });
  const cached = workflowCache.get(cacheKey);
  if (cached) {
    const cachedProgress: StepProgress[] = cached.plan.steps.map((s) => ({
      id: s.id,
      title: STEP_TITLES[s.id],
      instruction: s.instruction,
      rules: s.rules,
      round: 1,
      maxRounds: MAX_REWORK_ROUNDS,
      status: cached.flaggedSteps.includes(s.id) ? 'flagged' : 'passed',
      needsHumanAttention: cached.flaggedSteps.includes(s.id),
    }));
    hooks.onStepsProgress(cachedProgress);
    hooks.onApprovedPartial(cached.approved);
    hooks.onMistakesChange(cached.mistakes);
    hooks.onHealthChange?.(cached.health);
    hooks.onEvent({
      agent: 'system',
      step: '',
      round: 0,
      status: 'waiting',
      message: `Loaded verified plan from in-memory cache (Health Score: ${cached.health.score}/100).`,
      time: nowTime(),
    });
    return cached;
  }

  const approved: ApprovedOutputs = {};
  const flaggedSteps: PlanStepId[] = [];
  let mistakes: MistakeLogEntry[] = [];
  let lastScore = 0;
  let usedBackupFallback = config.mode === 'demo_backup';

  const emit = (event: EngineEvent): void => hooks.onEvent(event);
  const onFallback = (msg: string): void =>
    emit({
      agent: 'system',
      step: '',
      round: 0,
      status: 'rework',
      message: msg,
      time: nowTime(),
    });

  emit({
    agent: 'mastermind',
    step: '',
    round: 0,
    status: 'working',
    message: `Breaking down "${input.eventType}" (${input.guests} guests, ₹${input.budget.toLocaleString('en-IN')}) into Schedule, Budget, and Checklist with acceptance rules...`,
    time: nowTime(),
  });

  const mastermindRes = await runMastermind(input, config, onFallback, signal);
  const plan = mastermindRes.output;
  if (mastermindRes.usedFallback) usedBackupFallback = true;

  let progress: StepProgress[] = plan.steps.map((s) => ({
    id: s.id,
    title: STEP_TITLES[s.id],
    instruction: s.instruction,
    rules: s.rules,
    round: 0,
    maxRounds: MAX_REWORK_ROUNDS,
    status: 'pending',
    needsHumanAttention: false,
  }));
  hooks.onStepsProgress(progress);

  const emitHealth = (reason: string): HealthScoreState => {
    const nextScore = computeHealthScore(progress, mistakes, true);
    const health: HealthScoreState = {
      score: nextScore,
      delta: nextScore - lastScore,
      reason,
    };
    lastScore = nextScore;
    hooks.onHealthChange?.(health);
    return health;
  };

  let latestHealth = emitHealth('Mastermind decomposed event brief');

  const updateProgress = (stepId: PlanStepId, patch: Partial<StepProgress>): void => {
    progress = progress.map((p) => (p.id === stepId ? { ...p, ...patch } : p));
    hooks.onStepsProgress(progress);
  };

  emit({
    agent: 'mastermind',
    step: '',
    round: 0,
    status: 'passed',
    message: `Plan brief ready. Workhorse, execute Schedule → Budget → Checklist and obey all acceptance rules.`,
    time: nowTime(),
  });

  for (const step of plan.steps) {
    const stepOutcome = await runStepReworkLoop({
      step,
      input,
      config,
      approved,
      initialIssues: [],
      mistakes,
      updateProgress,
      emitHealth: (reason) => {
        const nextScore = computeHealthScore(progress, mistakes, true);
        const h: HealthScoreState = {
          score: nextScore,
          delta: nextScore - lastScore,
          reason,
        };
        lastScore = nextScore;
        hooks.onHealthChange?.(h);
        return h;
      },
      emit,
      onFallback,
      onMistakesChange: (next) => {
        mistakes = next;
        hooks.onMistakesChange(next);
      },
      onApprovedPartial: hooks.onApprovedPartial,
      signal,
    });

    mistakes = stepOutcome.mistakes;
    latestHealth = stepOutcome.health;
    if (stepOutcome.usedFallback) usedBackupFallback = true;
    if (!stepOutcome.approvedStep) flaggedSteps.push(step.id);
  }

  emit({
    agent: 'system',
    step: '',
    round: 0,
    status: 'waiting',
    message: `Plan ready for human approval (Health Score: ${latestHealth.score}/100).`,
    time: nowTime(),
  });

  const finalResult: EngineRunResult = {
    plan,
    approved: {
      schedule: approved.schedule ?? [],
      budget: approved.budget ?? [],
      checklist: approved.checklist ?? [],
    },
    flaggedSteps,
    mistakes,
    health: latestHealth,
    usedBackupFallback,
  };

  workflowCache.set(cacheKey, finalResult);
  return finalResult;
}

/**
 * Reruns only the chosen step with a human revision comment as an issue,
 * then re-checks all later steps concurrently via Promise.all.
 */
export async function runRevisionWorkflow(
  params: {
    input: EventInput;
    config: EngineConfig;
    plan: MastermindOutput;
    currentApproved: Required<ApprovedOutputs>;
    currentMistakes: MistakeLogEntry[];
    currentFlagged: PlanStepId[];
    stepId: PlanStepId;
    comment: string;
  },
  hooks: OrchestratorHooks,
  signal?: AbortSignal
): Promise<EngineRunResult> {
  validateEventInput(params.input);

  const emit = (event: EngineEvent): void => hooks.onEvent(event);
  let usedBackupFallback = params.config.mode === 'demo_backup';
  const onFallback = (msg: string): void =>
    emit({
      agent: 'system',
      step: '',
      round: 0,
      status: 'rework',
      message: msg,
      time: nowTime(),
    });

  const approved: Required<ApprovedOutputs> = {
    schedule: [...params.currentApproved.schedule],
    budget: [...params.currentApproved.budget],
    checklist: [...params.currentApproved.checklist],
  };

  let mistakes = [...params.currentMistakes];
  const flaggedSet = new Set<PlanStepId>(params.currentFlagged);
  flaggedSet.delete(params.stepId);

  const targetIndex = STEP_ORDER.indexOf(params.stepId);
  const fallbackSteps = backupMastermind(params.input).steps;
  const targetStep =
    params.plan.steps.find((s) => s.id === params.stepId) ?? fallbackSteps[targetIndex];

  let progress: StepProgress[] = STEP_ORDER.map((id, idx) => {
    const step = params.plan.steps.find((s) => s.id === id) ?? fallbackSteps[idx];
    return {
      id,
      title: STEP_TITLES[id],
      instruction: step.instruction,
      rules: step.rules,
      round: idx < targetIndex ? 1 : 0,
      maxRounds: MAX_REWORK_ROUNDS,
      status: idx < targetIndex ? 'passed' : 'pending',
      needsHumanAttention: idx < targetIndex ? flaggedSet.has(id) : false,
    };
  });
  hooks.onStepsProgress(progress);

  let lastScore = computeHealthScore(progress, mistakes, true);
  const emitHealth = (reason: string): HealthScoreState => {
    const nextScore = computeHealthScore(progress, mistakes, true);
    const h: HealthScoreState = {
      score: nextScore,
      delta: nextScore - lastScore,
      reason,
    };
    lastScore = nextScore;
    hooks.onHealthChange?.(h);
    return h;
  };

  const updateProgress = (stepId: PlanStepId, patch: Partial<StepProgress>): void => {
    progress = progress.map((p) => (p.id === stepId ? { ...p, ...patch } : p));
    hooks.onStepsProgress(progress);
  };

  const priorApprovedForStep: ApprovedOutputs = {};
  if (targetIndex > 0) priorApprovedForStep.schedule = approved.schedule;
  if (targetIndex > 1) priorApprovedForStep.budget = approved.budget;

  const stepOutcome = await runStepReworkLoop({
    step: targetStep,
    input: params.input,
    config: params.config,
    approved: priorApprovedForStep,
    initialIssues: [
      {
        severity: 'major',
        problem: `Human revision request: ${params.comment}`,
        fix: params.comment,
      },
    ],
    mistakes,
    updateProgress,
    emitHealth,
    emit,
    onFallback,
    onMistakesChange: (next) => {
      mistakes = next;
      hooks.onMistakesChange(next);
    },
    onApprovedPartial: (partial) => {
      if (partial.schedule) approved.schedule = partial.schedule;
      if (partial.budget) approved.budget = partial.budget;
      if (partial.checklist) approved.checklist = partial.checklist;
      hooks.onApprovedPartial({ ...approved });
    },
    signal,
  });

  if (priorApprovedForStep.schedule && params.stepId === 'schedule') {
    approved.schedule = priorApprovedForStep.schedule;
  }
  if (priorApprovedForStep.budget && params.stepId === 'budget') {
    approved.budget = priorApprovedForStep.budget;
  }
  if (priorApprovedForStep.checklist && params.stepId === 'checklist') {
    approved.checklist = priorApprovedForStep.checklist;
  }

  mistakes = stepOutcome.mistakes;
  if (stepOutcome.usedFallback) usedBackupFallback = true;
  if (!stepOutcome.approvedStep) flaggedSet.add(params.stepId);

  // Re-check all later steps in parallel via Promise.all
  const laterIndices = STEP_ORDER.map((_, idx) => idx).filter(
    (idx) => idx > targetIndex
  );

  const laterReviews = await Promise.all(
    laterIndices.map(async (idx) => {
      const laterId = STEP_ORDER[idx];
      const laterStep =
        params.plan.steps.find((s) => s.id === laterId) ?? fallbackSteps[idx];
      const laterContext: ApprovedOutputs = {};
      if (idx > 0) laterContext.schedule = approved.schedule;
      if (idx > 1) laterContext.budget = approved.budget;

      updateProgress(laterId, { round: 1, status: 'working' });
      const review = await reviewStepOutput(
        laterStep,
        params.input,
        approved[laterId],
        laterContext,
        1,
        params.config,
        emit,
        onFallback,
        signal
      );
      return { laterId, laterStep, review };
    })
  );

  for (const { laterId, laterStep, review } of laterReviews) {
    if (review.usedFallback) usedBackupFallback = true;
    mistakes = appendLoggedIssues(
      mistakes,
      laterStep,
      1,
      review.codeIssues,
      review.devilIssues
    );

    if (review.passed) {
      flaggedSet.delete(laterId);
      mistakes = mistakes.map((m) =>
        m.stepId === laterId && m.status === 'open' ? { ...m, status: 'fixed' } : m
      );
      updateProgress(laterId, { status: 'passed', needsHumanAttention: false });
      emit({
        agent: 'devils_advocate',
        step: laterId,
        round: 1,
        status: 'passed',
        message: `Re-checked ${STEP_TITLES[laterId]} after revision — still passes.`,
        time: nowTime(),
      });
    } else {
      flaggedSet.add(laterId);
      mistakes = mistakes.map((m) =>
        m.stepId === laterId && m.status === 'open'
          ? { ...m, status: 'needs_human_attention' }
          : m
      );
      updateProgress(laterId, { status: 'flagged', needsHumanAttention: true });
      emit({
        agent: 'devils_advocate',
        step: laterId,
        round: 1,
        status: 'flagged',
        message: `Re-check of ${STEP_TITLES[laterId]} flagged issues after revision: needs human attention.`,
        time: nowTime(),
      });
    }
  }
  hooks.onMistakesChange(mistakes);

  const finalHealth = emitHealth(`Revision finished for ${STEP_TITLES[params.stepId]}`);

  emit({
    agent: 'system',
    step: '',
    round: 0,
    status: 'waiting',
    message: `Revision complete — awaiting human approval (Health Score: ${finalHealth.score}/100).`,
    time: nowTime(),
  });

  return {
    plan: params.plan,
    approved,
    flaggedSteps: Array.from(flaggedSet),
    mistakes,
    health: finalHealth,
    usedBackupFallback,
  };
}
