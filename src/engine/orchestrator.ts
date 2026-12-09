import {
  backupDevilsAdvocate,
  backupMastermind,
  backupWorkhorse,
} from './backupEngine';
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
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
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
    await pause(550, signal);
    return { output: backupMastermind(input), usedFallback: false };
  }

  try {
    const res = await callAgentJson(
      config,
      AGENT_PROMPTS.mastermind.systemPrompt,
      JSON.stringify({ input }),
      MastermindOutputSchema,
      {
        signal,
        onProviderFallback: (from, to, reason) =>
          onFallback(`Primary provider (${from}) failed (${reason}) — switching to ${to} backup...`),
      }
    );
    return { output: normalizeMastermind(res, input), usedFallback: false };
  } catch (err) {
    if (err instanceof AllProvidersFailedError) {
      onFallback('All live AI providers failed — using Offline Sample Backup for Mastermind.');
      await pause(300, signal);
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
    await pause(round === 1 ? 650 : 550, signal);
    return {
      items: backupWorkhorse(step, input, approved, issues, round),
      usedFallback: false,
    };
  }

  const payload = {
    step,
    input,
    earlierApprovedOutputs: approved,
    issuesToFix: issues,
    requiredOutputSchema: getWorkhorseSchemaForStep(step.id),
  };

  try {
    if (step.id === 'schedule') {
      const res = await callAgentJson(
        config,
        AGENT_PROMPTS.workhorse.systemPrompt,
        JSON.stringify(payload),
        ScheduleOutputSchema,
        {
          signal,
          onProviderFallback: (from, to, reason) =>
            onFallback(`Primary provider (${from}) failed (${reason}) — switching to ${to} backup...`),
        }
      );
      return { items: res.items, usedFallback: false };
    }
    if (step.id === 'budget') {
      const res = await callAgentJson(
        config,
        AGENT_PROMPTS.workhorse.systemPrompt,
        JSON.stringify(payload),
        BudgetOutputSchema,
        {
          signal,
          onProviderFallback: (from, to, reason) =>
            onFallback(`Primary provider (${from}) failed (${reason}) — switching to ${to} backup...`),
        }
      );
      return { items: res.items, usedFallback: false };
    }
    const res = await callAgentJson(
      config,
      AGENT_PROMPTS.workhorse.systemPrompt,
      JSON.stringify(payload),
      ChecklistOutputSchema,
      {
        signal,
        onProviderFallback: (from, to, reason) =>
          onFallback(`Primary provider (${from}) failed (${reason}) — switching to ${to} backup...`),
      }
    );
    return { items: res.items, usedFallback: false };
  } catch (err) {
    if (err instanceof AllProvidersFailedError) {
      onFallback(`All live AI providers failed — using Offline Sample Backup for ${STEP_TITLES[step.id]}.`);
      await pause(300, signal);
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
    await pause(550, signal);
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
        signal,
        onProviderFallback: (from, to, reason) =>
          onFallback(`Primary provider (${from}) failed (${reason}) — switching to ${to} backup...`),
      }
    );
    return { result: res, usedFallback: false };
  } catch (err) {
    if (err instanceof AllProvidersFailedError) {
      onFallback(`All live AI providers failed — using Offline Sample Backup for Devil's Advocate.`);
      await pause(300, signal);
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
  const blocking = hasBlockingIssues(allIssues);
  const passed = !blocking && (devilResult.verdict === 'pass' || devilResult.issues.length === 0);

  return {
    codeIssues,
    devilIssues: devilResult.issues,
    allIssues,
    passed,
    usedFallback,
  };
}

function logReviewIssues(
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

export async function runEngineWorkflow(
  input: EventInput,
  config: EngineConfig,
  hooks: OrchestratorHooks,
  signal?: AbortSignal
): Promise<EngineRunResult> {
  validateEventInput(input);

  const approved: ApprovedOutputs = {};
  const flaggedSteps: PlanStepId[] = [];
  let mistakes: MistakeLogEntry[] = [];
  let lastScore = 0;
  let usedBackupFallback = config.mode === 'demo_backup';

  const emit = (event: EngineEvent) => hooks.onEvent(event);
  const onFallback = (msg: string) =>
    emit({
      agent: 'system',
      step: '',
      round: 0,
      status: 'rework',
      message: msg,
      time: nowTime(),
    });
  const emitHealth = (
    progressSnapshot: StepProgress[],
    mistakesSnapshot: MistakeLogEntry[],
    hasPlan: boolean,
    reason: string
  ): HealthScoreState => {
    const nextScore = computeHealthScore(progressSnapshot, mistakesSnapshot, hasPlan);
    const health: HealthScoreState = {
      score: nextScore,
      delta: nextScore - lastScore,
      reason,
    };
    lastScore = nextScore;
    hooks.onHealthChange?.(health);
    return health;
  };

  // 1. Mastermind breaks request into schedule, budget, checklist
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
  let latestHealth = emitHealth(progress, mistakes, true, 'Mastermind decomposed event brief');

  const updateProgress = (stepId: PlanStepId, patch: Partial<StepProgress>) => {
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

  // 2. Execute each step in order: schedule -> budget -> checklist
  for (const step of plan.steps) {
    let issues: ReviewIssue[] = [];
    let latestOutput: ScheduleItem[] | BudgetItem[] | ChecklistItem[] = [];
    let stepApproved = false;

    for (let round = 1; round <= MAX_REWORK_ROUNDS; round++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

      updateProgress(step.id, {
        round,
        status: round === 1 ? 'working' : 'rework',
      });

      emit({
        agent: 'workhorse',
        step: step.id,
        round,
        status: round === 1 ? 'working' : 'rework',
        message:
          round === 1
            ? `Drafting ${STEP_TITLES[step.id]} now (Round ${round}/${MAX_REWORK_ROUNDS})...`
            : `Got it — fixing ${issues.length} issue(s) on ${STEP_TITLES[step.id]}: ${issues.map((i) => i.fix).join(' ')}`,
        time: nowTime(),
      });

      const workRes = await runWorkhorse(
        step,
        input,
        approved,
        issues,
        round,
        config,
        onFallback,
        signal
      );
      latestOutput = workRes.items;
      if (workRes.usedFallback) usedBackupFallback = true;

      // Keep UI preview updated
      if (step.id === 'schedule') approved.schedule = latestOutput as ScheduleItem[];
      if (step.id === 'budget') approved.budget = latestOutput as BudgetItem[];
      if (step.id === 'checklist') approved.checklist = latestOutput as ChecklistItem[];
      hooks.onApprovedPartial({ ...approved });

      emit({
        agent: 'workhorse',
        step: step.id,
        round,
        status: 'working',
        message: `Submitted ${STEP_TITLES[step.id]} v${round}: ${summarizeDraftForDebate(step.id, latestOutput)}. Ready for review.`,
        time: nowTime(),
      });

      const review = await reviewStepOutput(
        step,
        input,
        latestOutput,
        approved,
        round,
        config,
        emit,
        onFallback,
        signal
      );
      if (review.usedFallback) usedBackupFallback = true;

      mistakes = logReviewIssues(
        mistakes,
        step,
        round,
        review.codeIssues,
        review.devilIssues
      );
      hooks.onMistakesChange(mistakes);

      if (review.passed) {
        const hadEarlierOpen = mistakes.some(
          (m) => m.stepId === step.id && m.status === 'open'
        );
        mistakes = mistakes.map((m) =>
          m.stepId === step.id && m.status === 'open'
            ? { ...m, status: 'fixed' }
            : m
        );
        hooks.onMistakesChange(mistakes);

        updateProgress(step.id, { status: 'passed', needsHumanAttention: false });
        latestHealth = emitHealth(
          progress,
          mistakes,
          true,
          hadEarlierOpen
            ? `Fixes verified on ${STEP_TITLES[step.id]}`
            : `${STEP_TITLES[step.id]} passed first-pass audit`
        );

        emit({
          agent: 'devils_advocate',
          step: step.id,
          round,
          status: 'passed',
          message: hadEarlierOpen
            ? `Verified — all fixes look solid on ${STEP_TITLES[step.id]}! Plan Health Score is now ${latestHealth.score}/100.`
            : `${STEP_TITLES[step.id]} passed all code checks and risk review with no blocking issues.`,
          time: nowTime(),
        });
        stepApproved = true;
        break;
      }

      latestHealth = emitHealth(
        progress,
        mistakes,
        true,
        `Found ${review.allIssues.length} issue(s) in ${STEP_TITLES[step.id]}`
      );
      issues = review.allIssues;

      if (round < MAX_REWORK_ROUNDS) {
        emit({
          agent: 'devils_advocate',
          step: step.id,
          round,
          status: 'rework',
          message: `Hold on — I found ${review.allIssues.length} problem(s) in ${STEP_TITLES[step.id]}: ${review.allIssues.map((i, idx) => `(${idx + 1}) ${i.problem}`).join(' ')} Send it back for rework.`,
          time: nowTime(),
        });
      }
    }

    if (!stepApproved) {
      flaggedSteps.push(step.id);
      mistakes = mistakes.map((m) =>
        m.stepId === step.id && m.status === 'open'
          ? { ...m, status: 'needs_human_attention' }
          : m
      );
      hooks.onMistakesChange(mistakes);

      updateProgress(step.id, { status: 'flagged', needsHumanAttention: true });
      latestHealth = emitHealth(
        progress,
        mistakes,
        true,
        `${STEP_TITLES[step.id]} flagged for human attention`
      );

      emit({
        agent: 'devils_advocate',
        step: step.id,
        round: MAX_REWORK_ROUNDS,
        status: 'flagged',
        message: `${STEP_TITLES[step.id]} reached max 3 rework rounds and is flagged: needs human attention.`,
        time: nowTime(),
      });
    }
  }

  emit({
    agent: 'system',
    step: '',
    round: 0,
    status: 'waiting',
    message: `Plan ready for human approval (Health Score: ${latestHealth.score}/100).`,
    time: nowTime(),
  });

  return {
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
}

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

  const emit = (event: EngineEvent) => hooks.onEvent(event);
  let usedBackupFallback = params.config.mode === 'demo_backup';
  const onFallback = (msg: string) =>
    emit({
      agent: 'system',
      step: '',
      round: 0,
      status: 'rework',
      message: msg,
      time: nowTime(),
    });
  let lastScore = computeHealthScore(
    STEP_ORDER.map((id) => ({
      id,
      title: STEP_TITLES[id],
      instruction: '',
      rules: [],
      round: 1,
      maxRounds: MAX_REWORK_ROUNDS,
      status: params.currentFlagged.includes(id) ? 'flagged' : 'passed',
      needsHumanAttention: params.currentFlagged.includes(id),
    })),
    params.currentMistakes,
    true
  );

  const emitHealth = (
    progressSnapshot: StepProgress[],
    mistakesSnapshot: MistakeLogEntry[],
    reason: string
  ): HealthScoreState => {
    const nextScore = computeHealthScore(progressSnapshot, mistakesSnapshot, true);
    const health: HealthScoreState = {
      score: nextScore,
      delta: nextScore - lastScore,
      reason,
    };
    lastScore = nextScore;
    hooks.onHealthChange?.(health);
    return health;
  };
  const approved: Required<ApprovedOutputs> = {
    schedule: [...params.currentApproved.schedule],
    budget: [...params.currentApproved.budget],
    checklist: [...params.currentApproved.checklist],
  };

  let mistakes = [...params.currentMistakes];
  const flaggedSet = new Set<PlanStepId>(params.currentFlagged);

  const targetIndex = STEP_ORDER.indexOf(params.stepId);
  const targetStep =
    params.plan.steps.find((s) => s.id === params.stepId) ??
    backupMastermind(params.input).steps[targetIndex];

  let progress: StepProgress[] = STEP_ORDER.map((id, idx) => {
    const step = params.plan.steps.find((s) => s.id === id) ?? backupMastermind(params.input).steps[idx];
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

  const updateProgress = (stepId: PlanStepId, patch: Partial<StepProgress>) => {
    progress = progress.map((p) => (p.id === stepId ? { ...p, ...patch } : p));
    hooks.onStepsProgress(progress);
  };

  // Clear open flags on chosen step before rerunning
  flaggedSet.delete(params.stepId);

  // Rerun ONLY the chosen step with the human comment as an issue
  let issues: ReviewIssue[] = [
    {
      severity: 'major',
      problem: `Human revision request: ${params.comment}`,
      fix: params.comment,
    },
  ];
  let stepApproved = false;

  const priorApprovedForStep: ApprovedOutputs = {};
  if (targetIndex > 0) priorApprovedForStep.schedule = approved.schedule;
  if (targetIndex > 1) priorApprovedForStep.budget = approved.budget;

  for (let round = 1; round <= MAX_REWORK_ROUNDS; round++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    updateProgress(params.stepId, { round, status: 'rework' });

    emit({
      agent: 'workhorse',
      step: params.stepId,
      round,
      status: 'rework',
      message: `Re-running ${STEP_TITLES[params.stepId]} for revision (Round ${round}/${MAX_REWORK_ROUNDS})...`,
      time: nowTime(),
    });

    const revisedRes = await runWorkhorse(
      targetStep,
      params.input,
      priorApprovedForStep,
      issues,
      round,
      params.config,
      onFallback,
      signal
    );
    const revised = revisedRes.items;
    if (revisedRes.usedFallback) usedBackupFallback = true;

    if (params.stepId === 'schedule') approved.schedule = revised as ScheduleItem[];
    if (params.stepId === 'budget') approved.budget = revised as BudgetItem[];
    if (params.stepId === 'checklist') approved.checklist = revised as ChecklistItem[];
    hooks.onApprovedPartial({ ...approved });

    const review = await reviewStepOutput(
      targetStep,
      params.input,
      revised,
      priorApprovedForStep,
      round,
      params.config,
      emit,
      onFallback,
      signal
    );
    if (review.usedFallback) usedBackupFallback = true;

    mistakes = logReviewIssues(
      mistakes,
      targetStep,
      round,
      review.codeIssues,
      review.devilIssues
    );
    hooks.onMistakesChange(mistakes);

    if (review.passed) {
      mistakes = mistakes.map((m) =>
        m.stepId === params.stepId && m.status === 'open'
          ? { ...m, status: 'fixed' }
          : m
      );
      hooks.onMistakesChange(mistakes);

      updateProgress(params.stepId, { status: 'passed', needsHumanAttention: false });

      emit({
        agent: 'devils_advocate',
        step: params.stepId,
        round,
        status: 'passed',
        message: `Revised ${STEP_TITLES[params.stepId]} passed code checks and Devil's Advocate.`,
        time: nowTime(),
      });
      stepApproved = true;
      break;
    }

    issues = review.allIssues;
    if (round < MAX_REWORK_ROUNDS) {
      emit({
        agent: 'devils_advocate',
        step: params.stepId,
        round,
        status: 'rework',
        message: `Revision round ${round} found ${review.allIssues.length} issue(s): ${review.allIssues.map((i) => i.problem).join(' | ')}`,
        time: nowTime(),
      });
    }
  }

  if (!stepApproved) {
    flaggedSet.add(params.stepId);
    mistakes = mistakes.map((m) =>
      m.stepId === params.stepId && m.status === 'open'
        ? { ...m, status: 'needs_human_attention' }
        : m
    );
    hooks.onMistakesChange(mistakes);
    updateProgress(params.stepId, { status: 'flagged', needsHumanAttention: true });

    emit({
      agent: 'devils_advocate',
      step: params.stepId,
      round: MAX_REWORK_ROUNDS,
      status: 'flagged',
      message: `Revised ${STEP_TITLES[params.stepId]} hit max 3 rounds: needs human attention.`,
      time: nowTime(),
    });
  }

  // Rerun checks (codeChecks + Devil's Advocate) on later steps without re-running Workhorse
  for (let idx = targetIndex + 1; idx < STEP_ORDER.length; idx++) {
    const laterId = STEP_ORDER[idx];
    const laterStep =
      params.plan.steps.find((s) => s.id === laterId) ??
      backupMastermind(params.input).steps[idx];

    const laterApprovedContext: ApprovedOutputs = {};
    if (idx > 0) laterApprovedContext.schedule = approved.schedule;
    if (idx > 1) laterApprovedContext.budget = approved.budget;

    const laterOutput = approved[laterId];
    updateProgress(laterId, { round: 1, status: 'working' });

    const laterReview = await reviewStepOutput(
      laterStep,
      params.input,
      laterOutput,
      laterApprovedContext,
      1,
      params.config,
      emit,
      onFallback,
      signal
    );
    if (laterReview.usedFallback) usedBackupFallback = true;

    mistakes = logReviewIssues(
      mistakes,
      laterStep,
      1,
      laterReview.codeIssues,
      laterReview.devilIssues
    );

    if (laterReview.passed) {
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

    hooks.onMistakesChange(mistakes);
  }

  const finalHealth = emitHealth(
    progress,
    mistakes,
    `Revision finished for ${STEP_TITLES[params.stepId]}`
  );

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
