export type AgentRole = 'mastermind' | 'workhorse' | 'devils_advocate';

export type EngineActor = AgentRole | 'code_checks' | 'human' | 'system';

export type PlanStepId = 'schedule' | 'budget' | 'checklist';

export type EngineEventStatus = 'working' | 'passed' | 'rework' | 'flagged' | 'waiting';

export type IssueSeverity = 'critical' | 'major' | 'minor';

export interface EventInput {
  eventType: string;
  date: string; // YYYY-MM-DD
  budget: number;
  guests: number;
  notes: string;
}

export interface MastermindStep {
  id: PlanStepId;
  instruction: string;
  rules: string[];
}

export interface MastermindOutput {
  steps: MastermindStep[];
}

export interface ScheduleItem {
  start: string; // HH:MM
  end: string;   // HH:MM
  title: string;
  owner: string;
}

export interface BudgetItem {
  category: string;
  amount: number;
  note: string;
}

export interface ChecklistItem {
  task: string;
  owner: string;
  due: string; // YYYY-MM-DD
}

export type StepOutputMap = {
  schedule: { items: ScheduleItem[] };
  budget: { items: BudgetItem[] };
  checklist: { items: ChecklistItem[] };
};

export interface ApprovedOutputs {
  schedule?: ScheduleItem[];
  budget?: BudgetItem[];
  checklist?: ChecklistItem[];
}

export interface ReviewIssue {
  severity: IssueSeverity;
  problem: string;
  fix: string;
}

export interface DevilsAdvocateOutput {
  verdict: 'pass' | 'fail';
  issues: ReviewIssue[];
}

export interface EngineEvent {
  agent: EngineActor;
  step: PlanStepId | '';
  round: number;
  status: EngineEventStatus;
  message: string;
  time: string;
}

export interface MistakeLogEntry {
  id: string;
  stepId: PlanStepId;
  stepTitle: string;
  round: number;
  source: 'code_checks' | 'devils_advocate';
  severity: IssueSeverity;
  problem: string;
  fix: string;
  status: 'open' | 'fixed' | 'needs_human_attention';
}

export interface StepProgress {
  id: PlanStepId;
  title: string;
  instruction: string;
  rules: string[];
  round: number;
  maxRounds: number;
  status: 'pending' | 'working' | 'passed' | 'rework' | 'flagged';
  needsHumanAttention: boolean;
}

export type EngineMode = 'server_live' | 'demo_backup';

export interface EngineConfig {
  mode: EngineMode;
  provider: 'gemini' | 'openai';
  model: string;
  simulateMaxRoundsHit: boolean;
}

export interface HealthScoreState {
  score: number;
  delta: number;
  reason: string;
}

export interface EngineRunResult {
  plan: MastermindOutput;
  approved: Required<ApprovedOutputs>;
  flaggedSteps: PlanStepId[];
  mistakes: MistakeLogEntry[];
  health: HealthScoreState;
  usedBackupFallback: boolean;
}
