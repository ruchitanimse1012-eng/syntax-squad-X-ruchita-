import type {
  ApprovedOutputs,
  EngineEvent,
  EngineMode,
  EventInput,
  HealthScoreState,
  MastermindOutput,
  MistakeLogEntry,
  PlanStepId,
} from '../engine/types';

export interface SavedEventPlan {
  id: string;
  savedAt: string;
  input: EventInput;
  plan: MastermindOutput;
  approved: Required<ApprovedOutputs>;
  flaggedSteps: PlanStepId[];
  mistakes: MistakeLogEntry[];
  events: EngineEvent[];
  health: HealthScoreState;
  checkedTasks: Record<number, boolean>;
  engineMode: EngineMode;
  isFinalApproved: boolean;
}

const STORAGE_KEY = 'agent_trio_saved_plans_v1';
const MAX_SAVED_PLANS = 20;

export function loadSavedPlans(): SavedEventPlan[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedEventPlan[]) : [];
  } catch {
    return [];
  }
}

export function upsertSavedPlan(entry: SavedEventPlan): SavedEventPlan[] {
  const existing = loadSavedPlans();
  const filtered = existing.filter((p) => p.id !== entry.id);
  const next = [entry, ...filtered].slice(0, MAX_SAVED_PLANS);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }
  return next;
}

export function deleteSavedPlan(id: string): SavedEventPlan[] {
  const existing = loadSavedPlans();
  const next = existing.filter((p) => p.id !== id);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}
