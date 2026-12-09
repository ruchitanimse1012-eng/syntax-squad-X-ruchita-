# Specification — The Agent Trio (AI Event Planner)

## Problem (3 Lines)
Single-prompt AI event planners often produce overlapping schedules, exceed budget caps, and omit contingency reserves or safety tasks.
Teams need a transparent multi-agent workflow that catches math, timing, and risk mistakes automatically before a human signs off.
This app coordinates three specialized agents alongside deterministic code checks to deliver an audited, exportable INR event plan.

---

## Requirement Coverage

| Requirement | File / Feature That Covers It |
| --- | --- |
| Event input form (type, date, budget in ₹, guests, notes) + sample chips | `src/components/StartScreen.tsx`, `src/engine/prompts/index.ts` (`SAMPLE_EVENTS`) |
| Three distinct AI agents (Mastermind, Workhorse, Devil's Advocate) | `src/engine/prompts/{mastermind,workhorse,devilsAdvocate}.ts`, `src/engine/orchestrator.ts` |
| Max 3 rework rounds per step (`schedule`, `budget`, `checklist`) | `src/engine/orchestrator.ts` (`MAX_REWORK_ROUNDS = 3`) |
| Plain-code math, dates, and rule checks (not in LLM) | `src/lib/plan-math.ts`, `src/lib/validators.ts`, `src/engine/codeChecks.ts` |
| Zod validation for all LLM JSON outputs + 1 retry on bad JSON | `src/lib/validators.ts`, `src/engine/serverClient.ts` |
| Provider fallback (Gemini -> OpenAI backup -> Offline sample fallback) | `src/engine/serverClient.ts`, `api/agent.ts`, `src/engine/backupEngine.ts` |
| Server-side API keys only (never in browser bundle) | `api/agent.ts`, `vite.config.ts`, `.env.example` |
| Live view of active agent, debate feed, and Plan Health Score | `src/components/WorkingScreen.tsx`, `src/engine/orchestrator.ts` |
| Log of mistakes caught and fixed (collapsible + expandable) | `src/components/ResultScreen.tsx` (`Mistakes Caught` panel) |
| Human approval gate + targeted step revision before final output | `src/components/ResultScreen.tsx` (fixed bottom Approve bar), `runRevisionWorkflow` |
| Schedule timeline, Budget donut chart (₹), tickable Checklist | `src/components/ResultScreen.tsx` |
| Exports: PDF, Markdown, JSON, Calendar (`.ics`), Invites & Vendor Brief | `src/utils/exportPdf.ts`, `src/utils/exportIcs.ts`, `src/utils/shareTemplates.ts` |
| Inline plan editing with live code checks + What-If budget scaler | `src/components/ResultScreen.tsx`, `src/utils/budgetScaler.ts` |
| Local saved plans history + side-by-side comparison | `src/utils/savedPlans.ts`, `src/components/ComparePlansModal.tsx` |

---

## Shared Data Types

Defined in [`src/engine/types.ts`](src/engine/types.ts) and validated at runtime via Zod schemas in [`src/lib/validators.ts`](src/lib/validators.ts):

```ts
export interface EventInput {
  eventType: string;
  date: string; // YYYY-MM-DD (today or future)
  budget: number; // > 0 (INR ₹)
  guests: number; // > 0
  notes: string;
}

export type PlanStepId = 'schedule' | 'budget' | 'checklist';

export interface MastermindStep {
  id: PlanStepId;
  instruction: string;
  rules: string[]; // 3 to 5 acceptance rules
}

export interface ScheduleItem {
  start: string; // HH:MM (24h)
  end: string;   // HH:MM (24h, strictly > start)
  title: string;
  owner: string;
}

export interface BudgetItem {
  category: string;
  amount: number; // >= 0 (INR ₹)
  note: string;
}

export interface ChecklistItem {
  task: string;
  owner: string;
  due: string; // YYYY-MM-DD (<= event date)
}

export interface ReviewIssue {
  severity: 'critical' | 'major' | 'minor';
  problem: string;
  fix: string;
}

export interface EngineEvent {
  agent: 'mastermind' | 'workhorse' | 'devils_advocate' | 'code_checks' | 'human' | 'system';
  step: PlanStepId | '';
  round: number;
  status: 'working' | 'passed' | 'rework' | 'flagged' | 'waiting';
  message: string;
  time: string;
}

export interface HealthScoreState {
  score: number; // 0..100
  delta: number;
  reason: string;
}
```
