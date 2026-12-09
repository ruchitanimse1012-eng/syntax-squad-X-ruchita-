import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { StartScreen } from './components/StartScreen';
import { runEngineWorkflow, runRevisionWorkflow } from './engine/orchestrator';
import { SAMPLE_EVENTS } from './engine/prompts';
import type {
  AgentRole,
  ApprovedOutputs,
  BudgetItem,
  EngineConfig,
  EngineEvent,
  EventInput,
  HealthScoreState,
  MastermindOutput,
  MistakeLogEntry,
  PlanStepId,
  StepProgress,
} from './engine/types';
import { toErrorMessage } from './lib/errors';
import {
  deleteSavedPlan,
  loadSavedPlans,
  upsertSavedPlan,
  type SavedEventPlan,
} from './utils/savedPlans';

const WorkingScreen = lazy(() => import('./components/WorkingScreen'));
const ResultScreen = lazy(() => import('./components/ResultScreen'));
const AgentConfigModal = lazy(() => import('./components/AgentConfigModal'));

type Screen = 'start' | 'working' | 'result';

const INITIAL_MESSAGES: Record<AgentRole, string> = {
  mastermind: 'Ready to break the request into schedule, budget, and checklist.',
  workhorse: 'Ready to complete each assigned step.',
  devils_advocate: 'Ready to check for real issues and safety risks.',
};

const EMPTY_APPROVED: Required<ApprovedOutputs> = {
  schedule: [],
  budget: [],
  checklist: [],
};

function ScreenFallback(): React.JSX.Element {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto max-w-xl rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm font-medium text-stone-700"
    >
      Loading view...
    </div>
  );
}

/** Root 3-screen application coordinating brief input, live agent debate, and approval. */
export function App(): React.JSX.Element {
  const [input, setInput] = useState<EventInput>(SAMPLE_EVENTS[0].input);
  const [engineConfig, setEngineConfig] = useState<EngineConfig>({
    mode: 'demo_backup',
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    simulateMaxRoundsHit: false,
  });
  const [configOpen, setConfigOpen] = useState(false);
  const [savedPlans, setSavedPlans] = useState<SavedEventPlan[]>(() =>
    loadSavedPlans()
  );
  const [currentPlanId, setCurrentPlanId] = useState<string>('');

  const [screen, setScreen] = useState<Screen>('start');
  const [isRunning, setIsRunning] = useState(false);
  const [isFinalApproved, setIsFinalApproved] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<
    { type: 'full' } | { type: 'revision'; stepId: PlanStepId; comment: string }
  >({ type: 'full' });

  const [activeAgent, setActiveAgent] = useState<AgentRole | null>(null);
  const [agentMessages, setAgentMessages] =
    useState<Record<AgentRole, string>>(INITIAL_MESSAGES);
  const [steps, setSteps] = useState<StepProgress[]>([]);
  const [events, setEvents] = useState<EngineEvent[]>([]);
  const [mistakes, setMistakes] = useState<MistakeLogEntry[]>([]);
  const [plan, setPlan] = useState<MastermindOutput>({ steps: [] });
  const [approved, setApproved] = useState<Required<ApprovedOutputs>>(EMPTY_APPROVED);
  const [flaggedSteps, setFlaggedSteps] = useState<PlanStepId[]>([]);
  const [checkedTasks, setCheckedTasks] = useState<Record<number, boolean>>({});
  const [usedBackupFallback, setUsedBackupFallback] = useState(false);
  const [health, setHealth] = useState<HealthScoreState>({
    score: 0,
    delta: 0,
    reason: 'Waiting to start',
  });

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/agent')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean;
            defaultProvider?: 'gemini' | 'openai';
          } | null
        ) => {
          if (!active || !data?.configured || !data.defaultProvider) return;
          const provider = data.defaultProvider;
          setEngineConfig((prev) => ({
            ...prev,
            mode: 'server_live',
            provider,
            model: provider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini',
          }));
        }
      )
      .catch(() => {
        // Stay on offline demo backup when /api/agent is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const persistIfApproved = useCallback(
    (overrides?: {
      isFinalApproved?: boolean;
      checkedTasks?: Record<number, boolean>;
      approved?: Required<ApprovedOutputs>;
    }): void => {
      const finalApproved = overrides?.isFinalApproved ?? isFinalApproved;
      if (!finalApproved || !currentPlanId) return;
      const updated = upsertSavedPlan({
        id: currentPlanId,
        savedAt: new Date().toISOString(),
        input,
        plan,
        approved: overrides?.approved ?? approved,
        flaggedSteps,
        mistakes,
        events,
        health,
        checkedTasks: overrides?.checkedTasks ?? checkedTasks,
        engineMode: usedBackupFallback ? 'demo_backup' : engineConfig.mode,
        isFinalApproved: true,
      });
      setSavedPlans(updated);
    },
    [
      approved,
      checkedTasks,
      currentPlanId,
      engineConfig.mode,
      events,
      flaggedSteps,
      health,
      input,
      isFinalApproved,
      mistakes,
      plan,
      usedBackupFallback,
    ]
  );

  const handleEngineEvent = useCallback((ev: EngineEvent): void => {
    setEvents((prev) => [...prev, ev]);

    if (
      ev.agent === 'mastermind' ||
      ev.agent === 'workhorse' ||
      ev.agent === 'devils_advocate'
    ) {
      setActiveAgent(ev.status === 'waiting' ? null : ev.agent);
      setAgentMessages((prev) => ({
        ...prev,
        [ev.agent]: ev.message,
      }));
    } else if (ev.agent === 'code_checks') {
      setActiveAgent('devils_advocate');
      setAgentMessages((prev) => ({
        ...prev,
        devils_advocate: ev.message,
      }));
    } else if (ev.status === 'waiting') {
      setActiveAgent(null);
    }
  }, []);

  const executeRun = async (configOverride?: EngineConfig): Promise<void> => {
    const activeConfig = configOverride ?? engineConfig;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setCurrentPlanId(`plan-${Date.now()}`);
    setErrorMsg(null);
    setLastAction({ type: 'full' });
    setScreen('working');
    setIsRunning(true);
    setIsFinalApproved(false);
    setUsedBackupFallback(activeConfig.mode === 'demo_backup');
    setCheckedTasks({});
    setActiveAgent(null);
    setAgentMessages(INITIAL_MESSAGES);
    setSteps([]);
    setEvents([]);
    setMistakes([]);
    setApproved(EMPTY_APPROVED);
    setFlaggedSteps([]);
    setHealth({ score: 0, delta: 0, reason: 'Starting agent trio...' });

    try {
      const result = await runEngineWorkflow(
        input,
        activeConfig,
        {
          onEvent: handleEngineEvent,
          onStepsProgress: (nextSteps) => setSteps(nextSteps),
          onMistakesChange: (nextMistakes) => setMistakes(nextMistakes),
          onApprovedPartial: (partial) =>
            setApproved({
              schedule: partial.schedule ?? [],
              budget: partial.budget ?? [],
              checklist: partial.checklist ?? [],
            }),
          onHealthChange: (nextHealth) => setHealth(nextHealth),
        },
        controller.signal
      );

      setPlan(result.plan);
      setApproved(result.approved);
      setFlaggedSteps(result.flaggedSteps);
      setMistakes(result.mistakes);
      setHealth(result.health);
      setUsedBackupFallback(result.usedBackupFallback);
      setActiveAgent(null);
      setIsRunning(false);
      setScreen('result');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setIsRunning(false);
        setActiveAgent(null);
        setScreen('start');
        return;
      }
      setIsRunning(false);
      setActiveAgent(null);
      setErrorMsg(toErrorMessage(err, 'Engine run failed.'));
      setScreen('start');
    }
  };

  const executeRevision = async (
    stepId: PlanStepId,
    comment: string,
    configOverride?: EngineConfig
  ): Promise<void> => {
    const activeConfig = configOverride ?? engineConfig;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    setLastAction({ type: 'revision', stepId, comment });
    setScreen('working');
    setIsRunning(true);
    setIsFinalApproved(false);

    setEvents((prev) => [
      ...prev,
      {
        agent: 'human',
        step: stepId,
        round: 0,
        status: 'rework',
        message: `Requested revision on ${stepId}: "${comment}"`,
        time: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      },
    ]);

    try {
      const result = await runRevisionWorkflow(
        {
          input,
          config: activeConfig,
          plan,
          currentApproved: approved,
          currentMistakes: mistakes,
          currentFlagged: flaggedSteps,
          stepId,
          comment,
        },
        {
          onEvent: handleEngineEvent,
          onStepsProgress: (nextSteps) => setSteps(nextSteps),
          onMistakesChange: (nextMistakes) => setMistakes(nextMistakes),
          onApprovedPartial: (partial) =>
            setApproved({
              schedule: partial.schedule ?? approved.schedule,
              budget: partial.budget ?? approved.budget,
              checklist: partial.checklist ?? approved.checklist,
            }),
          onHealthChange: (nextHealth) => setHealth(nextHealth),
        },
        controller.signal
      );

      setApproved(result.approved);
      setFlaggedSteps(result.flaggedSteps);
      setMistakes(result.mistakes);
      setHealth(result.health);
      setUsedBackupFallback(result.usedBackupFallback);
      setActiveAgent(null);
      setIsRunning(false);
      setScreen('result');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setIsRunning(false);
        setActiveAgent(null);
        setScreen('result');
        return;
      }
      setIsRunning(false);
      setActiveAgent(null);
      setErrorMsg(toErrorMessage(err, 'Revision run failed.'));
      setScreen('result');
    }
  };

  const handleRetry = (): void => {
    if (lastAction.type === 'revision') {
      void executeRevision(lastAction.stepId, lastAction.comment);
    } else {
      void executeRun();
    }
  };

  const handleUseBackupAndRetry = (): void => {
    const backupConfig: EngineConfig = { ...engineConfig, mode: 'demo_backup' };
    setEngineConfig(backupConfig);
    if (lastAction.type === 'revision') {
      void executeRevision(lastAction.stepId, lastAction.comment, backupConfig);
    } else {
      void executeRun(backupConfig);
    }
  };

  const handleAbort = useCallback((): void => {
    abortRef.current?.abort();
  }, []);

  const handleApprove = useCallback((): void => {
    setIsFinalApproved(true);
    persistIfApproved({ isFinalApproved: true });
  }, [persistIfApproved]);

  const handleToggleTask = useCallback(
    (idx: number): void => {
      const next = { ...checkedTasks, [idx]: !checkedTasks[idx] };
      setCheckedTasks(next);
      persistIfApproved({ checkedTasks: next });
    },
    [checkedTasks, persistIfApproved]
  );

  const handleUpdateApproved = useCallback(
    (nextApproved: Required<ApprovedOutputs>): void => {
      setApproved(nextApproved);
      persistIfApproved({ approved: nextApproved });
    },
    [persistIfApproved]
  );

  const handleApplyWhatIfScale = useCallback(
    (nextGuests: number, nextBudget: number, scaledBudget: BudgetItem[]): void => {
      setInput((prev) => ({
        ...prev,
        guests: nextGuests,
        budget: nextBudget,
      }));
      setApproved((prev) => ({
        ...prev,
        budget: scaledBudget,
      }));
    },
    []
  );

  const handleOpenSaved = useCallback((saved: SavedEventPlan): void => {
    setCurrentPlanId(saved.id);
    setInput(saved.input);
    setPlan(saved.plan);
    setApproved(saved.approved);
    setFlaggedSteps(saved.flaggedSteps);
    setMistakes(saved.mistakes);
    setEvents(saved.events);
    setHealth(saved.health);
    setCheckedTasks(saved.checkedTasks ?? {});
    setUsedBackupFallback(saved.engineMode === 'demo_backup');
    setIsFinalApproved(saved.isFinalApproved);
    setErrorMsg(null);
    setScreen('result');
  }, []);

  const handleDeleteSaved = useCallback((id: string): void => {
    setSavedPlans(deleteSavedPlan(id));
  }, []);

  const handlePlanAnother = useCallback((): void => {
    abortRef.current?.abort();
    setIsRunning(false);
    setIsFinalApproved(false);
    setErrorMsg(null);
    setScreen('start');
  }, []);

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#FAF9F6] text-stone-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-orange-600 focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>

      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="h-3 w-3 rounded-full bg-orange-600" aria-hidden="true" />
            <h1 className="text-base font-extrabold tracking-tight text-stone-900">
              The Agent Trio
            </h1>
            <span className="hidden text-xs font-medium text-stone-600 sm:inline">
              AI Event Planner
            </span>
          </div>

          <div className="flex items-center gap-3">
            <nav
              aria-label="Workflow steps"
              className="hidden items-center gap-2 text-xs font-semibold text-stone-600 md:flex"
            >
              <span className={screen === 'start' ? 'text-orange-700' : ''}>
                1. Brief
              </span>
              <span aria-hidden="true">/</span>
              <span className={screen === 'working' ? 'text-orange-700' : ''}>
                2. Working
              </span>
              <span aria-hidden="true">/</span>
              <span className={screen === 'result' ? 'text-orange-700' : ''}>
                3. Result
              </span>
            </nav>

            <button
              type="button"
              onClick={() => setConfigOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-800 transition hover:border-stone-400 hover:bg-stone-50"
            >
              <SlidersHorizontal
                className="h-3.5 w-3.5 text-orange-600"
                aria-hidden="true"
              />
              <span>
                {engineConfig.mode === 'demo_backup'
                  ? 'Demo Mode (Backup)'
                  : `Live AI (${engineConfig.provider})`}
              </span>
            </button>
          </div>
        </div>
      </header>

      <div className="sr-only" aria-live="polite">
        {screen === 'working' && activeAgent
          ? `${activeAgent} is working. Plan Health Score ${health.score} out of 100.`
          : screen === 'result'
            ? `Event plan ready. Health score ${health.score} out of 100.`
            : ''}
      </div>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-6xl px-4 py-6 focus:outline-none sm:px-6 sm:py-8"
      >
        {errorMsg && (
          <div
            role="alert"
            className="mx-auto mb-6 flex max-w-2xl flex-col justify-between gap-3 rounded-2xl border border-orange-300 bg-orange-50 p-4 text-sm text-orange-950 sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-orange-600"
                aria-hidden="true"
              />
              <span>{errorMsg}</span>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </button>
              {engineConfig.mode === 'server_live' && (
                <button
                  type="button"
                  onClick={handleUseBackupAndRetry}
                  className="inline-flex min-h-[36px] items-center rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                >
                  Use Offline Backup
                </button>
              )}
            </div>
          </div>
        )}

        <div key={screen} className="animate-screen-enter">
          {screen === 'start' && (
            <StartScreen
              input={input}
              engineMode={engineConfig.mode}
              savedPlans={savedPlans}
              onChange={setInput}
              onStart={() => void executeRun()}
              onOpenSaved={handleOpenSaved}
              onDeleteSaved={handleDeleteSaved}
            />
          )}

          {screen === 'working' && (
            <Suspense fallback={<ScreenFallback />}>
              <WorkingScreen
                input={input}
                engineMode={engineConfig.mode}
                activeAgent={activeAgent}
                agentMessages={agentMessages}
                steps={steps}
                events={events}
                health={health}
                isRunning={isRunning}
                onAbort={handleAbort}
              />
            </Suspense>
          )}

          {screen === 'result' && (
            <Suspense fallback={<ScreenFallback />}>
              <ResultScreen
                input={input}
                engineMode={usedBackupFallback ? 'demo_backup' : engineConfig.mode}
                approved={approved}
                flaggedSteps={flaggedSteps}
                mistakes={mistakes}
                events={events}
                health={health}
                checkedTasks={checkedTasks}
                isFinalApproved={isFinalApproved}
                onToggleTask={handleToggleTask}
                onUpdateApproved={handleUpdateApproved}
                onApplyWhatIfScale={handleApplyWhatIfScale}
                onApprove={handleApprove}
                onRequestRevision={(stepId, comment) =>
                  void executeRevision(stepId, comment)
                }
                onPlanAnother={handlePlanAnother}
              />
            </Suspense>
          )}
        </div>
      </main>

      {configOpen && (
        <Suspense fallback={null}>
          <AgentConfigModal
            open={configOpen}
            config={engineConfig}
            onClose={() => setConfigOpen(false)}
            onChange={setEngineConfig}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
