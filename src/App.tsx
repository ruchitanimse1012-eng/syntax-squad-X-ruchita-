import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, AlertCircle, RotateCcw } from 'lucide-react';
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
import { AgentConfigModal } from './components/AgentConfigModal';
import { ResultScreen } from './components/ResultScreen';
import { StartScreen } from './components/StartScreen';
import { WorkingScreen } from './components/WorkingScreen';
import {
  deleteSavedPlan,
  loadSavedPlans,
  upsertSavedPlan,
  type SavedEventPlan,
} from './utils/savedPlans';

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

export function App() {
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
      .then((data: { configured?: boolean; defaultProvider?: 'gemini' | 'openai' } | null) => {
        if (!active || !data?.configured || !data.defaultProvider) return;
        const provider = data.defaultProvider;
        setEngineConfig((prev) => ({
          ...prev,
          mode: 'server_live',
          provider,
          model: provider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini',
        }));
      })
      .catch(() => {
        // Stay on offline demo backup when /api/agent is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const persistIfApproved = (overrides?: {
    isFinalApproved?: boolean;
    checkedTasks?: Record<number, boolean>;
    approved?: Required<ApprovedOutputs>;
  }) => {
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
  };

  const handleEngineEvent = (ev: EngineEvent) => {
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
  };

  const executeRun = async (configOverride?: EngineConfig) => {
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
      setErrorMsg(err instanceof Error ? err.message : 'Engine run failed.');
      setScreen('start');
    }
  };

  const executeRevision = async (
    stepId: PlanStepId,
    comment: string,
    configOverride?: EngineConfig
  ) => {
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
      setErrorMsg(err instanceof Error ? err.message : 'Revision run failed.');
      setScreen('result');
    }
  };

  const handleRetry = () => {
    if (lastAction.type === 'revision') {
      void executeRevision(lastAction.stepId, lastAction.comment);
    } else {
      void executeRun();
    }
  };

  const handleUseBackupAndRetry = () => {
    const backupConfig: EngineConfig = { ...engineConfig, mode: 'demo_backup' };
    setEngineConfig(backupConfig);
    if (lastAction.type === 'revision') {
      void executeRevision(lastAction.stepId, lastAction.comment, backupConfig);
    } else {
      void executeRun(backupConfig);
    }
  };

  const handleAbort = () => {
    abortRef.current?.abort();
  };

  const handleApprove = () => {
    setIsFinalApproved(true);
    persistIfApproved({ isFinalApproved: true });
  };

  const handleToggleTask = (idx: number) => {
    const next = { ...checkedTasks, [idx]: !checkedTasks[idx] };
    setCheckedTasks(next);
    persistIfApproved({ checkedTasks: next });
  };

  const handleUpdateApproved = (nextApproved: Required<ApprovedOutputs>) => {
    setApproved(nextApproved);
    persistIfApproved({ approved: nextApproved });
  };

  const handleApplyWhatIfScale = (
    nextGuests: number,
    nextBudget: number,
    scaledBudget: BudgetItem[]
  ) => {
    setInput((prev) => ({
      ...prev,
      guests: nextGuests,
      budget: nextBudget,
    }));
    setApproved((prev) => ({
      ...prev,
      budget: scaledBudget,
    }));
  };

  const handleOpenSaved = (saved: SavedEventPlan) => {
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
  };

  const handleDeleteSaved = (id: string) => {
    setSavedPlans(deleteSavedPlan(id));
  };

  const handlePlanAnother = () => {
    abortRef.current?.abort();
    setIsRunning(false);
    setIsFinalApproved(false);
    setErrorMsg(null);
    setScreen('start');
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#FAF9F6] text-stone-900">
      {/* Minimal Top Bar */}
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="h-3 w-3 rounded-full bg-orange-600" />
            <h1 className="text-base font-extrabold tracking-tight text-stone-900">
              The Agent Trio
            </h1>
            <span className="hidden text-xs font-medium text-stone-500 sm:inline">
              AI Event Planner
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 text-xs font-semibold text-stone-500 md:flex">
              <span className={screen === 'start' ? 'text-orange-600' : ''}>1. Brief</span>
              <span>/</span>
              <span className={screen === 'working' ? 'text-orange-600' : ''}>2. Working</span>
              <span>/</span>
              <span className={screen === 'result' ? 'text-orange-600' : ''}>3. Result</span>
            </div>

            <button
              type="button"
              onClick={() => setConfigOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-700 transition hover:border-stone-400 hover:bg-stone-50"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-orange-600" />
              <span>
                {engineConfig.mode === 'demo_backup'
                  ? 'Demo Mode (Backup)'
                  : `Live AI (${engineConfig.provider})`}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Screen Container */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {errorMsg && (
          <div className="mx-auto mb-6 flex max-w-2xl flex-col justify-between gap-3 rounded-2xl border border-orange-300 bg-orange-50 p-4 text-sm text-orange-900 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
              <span>{errorMsg}</span>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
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
          )}

          {screen === 'result' && (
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
              onRequestRevision={(stepId, comment) => void executeRevision(stepId, comment)}
              onPlanAnother={handlePlanAnother}
            />
          )}
        </div>
      </main>

      <AgentConfigModal
        open={configOpen}
        config={engineConfig}
        onClose={() => setConfigOpen(false)}
        onChange={setEngineConfig}
      />
    </div>
  );
}

export default App;
