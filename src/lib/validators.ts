import { z } from 'zod';
import type {
  BudgetItem,
  ChecklistItem,
  EventInput,
  PlanStepId,
  ReviewIssue,
  ScheduleItem,
} from '../engine/types';
import {
  computeBudgetTotal,
  computeReserveMetrics,
  isValidISODate,
  parseTimeToMinutes,
  todayLocalISO,
} from './plan-math';

// ---- Zod Schemas for Input & All LLM Outputs ----

export const PlanStepIdSchema = z.enum(['schedule', 'budget', 'checklist']);

export const EventInputSchema = z.object({
  eventType: z.string().trim().min(1, 'Event type is required.'),
  date: z
    .string()
    .refine(isValidISODate, 'Please enter a valid event date (YYYY-MM-DD).')
    .refine((d) => d >= todayLocalISO(), 'Event date cannot be in the past.'),
  budget: z.number().finite().gt(0, 'Budget must be greater than 0.'),
  guests: z.number().finite().gt(0, 'Guests must be greater than 0.'),
  notes: z.string().default(''),
});

export const MastermindStepSchema = z.object({
  id: PlanStepIdSchema,
  instruction: z.string().trim().min(1),
  rules: z.array(z.string().trim().min(1)).min(1).max(6),
});

export const MastermindOutputSchema = z.object({
  steps: z.array(MastermindStepSchema).min(1).max(3),
});

export const ScheduleItemSchema = z.object({
  start: z.string().trim().min(1),
  end: z.string().trim().min(1),
  title: z.string().trim().min(1),
  owner: z.string().trim().default(''),
});

export const ScheduleOutputSchema = z.object({
  items: z.array(ScheduleItemSchema).min(1),
});

export const BudgetItemSchema = z.object({
  category: z.string().trim().min(1),
  amount: z.number().finite(),
  note: z.string().default(''),
});

export const BudgetOutputSchema = z.object({
  items: z.array(BudgetItemSchema).min(1),
});

export const ChecklistItemSchema = z.object({
  task: z.string().trim().min(1),
  owner: z.string().default(''),
  due: z.string().trim().min(1),
});

export const ChecklistOutputSchema = z.object({
  items: z.array(ChecklistItemSchema).min(1),
});

export const ReviewIssueSchema = z.object({
  severity: z.enum(['critical', 'major', 'minor']),
  problem: z.string().trim().min(1),
  fix: z.string().trim().min(1),
});

export const DevilsAdvocateOutputSchema = z.object({
  verdict: z.enum(['pass', 'fail']),
  issues: z.array(ReviewIssueSchema),
});

export function validateEventInput(input: EventInput): void {
  const result = EventInputSchema.safeParse(input);
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message || 'Invalid event input.');
  }
}

// ---- Deterministic Code Checks (No AI) ----

export function runScheduleCodeChecks(items: ScheduleItem[]): ReviewIssue[] {
  const issues: ReviewIssue[] = [];

  if (!Array.isArray(items) || items.length === 0) {
    return [
      {
        severity: 'critical',
        problem: 'Schedule has no items.',
        fix: 'Add at least one scheduled block with valid start and end times.',
      },
    ];
  }

  const parsed: Array<{ item: ScheduleItem; start: number; end: number }> = [];

  for (const item of items) {
    const start = parseTimeToMinutes(item.start);
    const end = parseTimeToMinutes(item.end);
    if (start === null || end === null) {
      issues.push({
        severity: 'critical',
        problem: `Invalid time format on "${item.title || 'Unnamed item'}" (${item.start} - ${item.end}).`,
        fix: 'Use 24-hour HH:MM format for both start and end.',
      });
      continue;
    }
    if (end <= start) {
      issues.push({
        severity: 'critical',
        problem: `Schedule item "${item.title}" ends (${item.end}) at or before it starts (${item.start}).`,
        fix: `Set end time after ${item.start}.`,
      });
      continue;
    }
    parsed.push({ item, start, end });
  }

  const sorted = [...parsed].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.start < prev.end) {
      issues.push({
        severity: 'critical',
        problem: `Schedule overlap: "${prev.item.title}" (${prev.item.start}-${prev.item.end}) overlaps with "${curr.item.title}" (${curr.item.start}-${curr.item.end}).`,
        fix: `Shift "${curr.item.title}" to start at or after ${prev.item.end}.`,
      });
    }
  }

  return issues;
}

export function runBudgetCodeChecks(
  items: BudgetItem[],
  input: EventInput
): ReviewIssue[] {
  const issues: ReviewIssue[] = [];

  if (!Array.isArray(items) || items.length === 0) {
    return [
      {
        severity: 'critical',
        problem: 'Budget split has no line items.',
        fix: 'Provide categorized budget items totaling up to the target budget with a 5-10% reserve.',
      },
    ];
  }

  for (const item of items) {
    if (!Number.isFinite(item.amount) || item.amount < 0) {
      issues.push({
        severity: 'critical',
        problem: `Negative or invalid amount (${item.amount}) on "${item.category}".`,
        fix: 'Ensure every budget category has a non-negative amount.',
      });
    }
  }

  const total = computeBudgetTotal(items);
  if (total > input.budget) {
    const over = Math.round(total - input.budget);
    issues.push({
      severity: 'critical',
      problem: `Total budget ₹${total.toLocaleString('en-IN')} exceeds the ₹${input.budget.toLocaleString('en-IN')} limit by ₹${over.toLocaleString('en-IN')}.`,
      fix: `Reduce allocations so the total does not exceed ₹${input.budget.toLocaleString('en-IN')}.`,
    });
  }

  const { hasReserveItem, reserveAmount, reservePct } = computeReserveMetrics(
    items,
    input.budget
  );

  if (!hasReserveItem || reservePct < 4.99 || reservePct > 10.01) {
    issues.push({
      severity: 'critical',
      problem: !hasReserveItem
        ? 'Missing a 5% to 10% contingency reserve line item.'
        : `Contingency reserve is ${reservePct.toFixed(1)}% (₹${reserveAmount.toLocaleString('en-IN')}), outside the required 5% to 10% range.`,
      fix: `Include a Reserve / Contingency category between ₹${Math.ceil(input.budget * 0.05).toLocaleString('en-IN')} (5%) and ₹${Math.floor(input.budget * 0.1).toLocaleString('en-IN')} (10%).`,
    });
  }

  return issues;
}

export function runChecklistCodeChecks(
  items: ChecklistItem[],
  input: EventInput
): ReviewIssue[] {
  const issues: ReviewIssue[] = [];

  if (!Array.isArray(items) || items.length === 0) {
    return [
      {
        severity: 'critical',
        problem: 'Checklist has no tasks.',
        fix: 'Add actionable checklist tasks with owners and due dates.',
      },
    ];
  }

  for (const item of items) {
    if (!item.owner || !item.owner.trim()) {
      issues.push({
        severity: 'critical',
        problem: `Checklist task "${item.task || 'Unnamed task'}" is missing an owner.`,
        fix: 'Assign a clear owner for every task.',
      });
    }
    if (!item.due || !isValidISODate(item.due)) {
      issues.push({
        severity: 'critical',
        problem: `Checklist task "${item.task}" has an invalid due date (${item.due || 'empty'}).`,
        fix: `Use YYYY-MM-DD format on or before ${input.date}.`,
      });
    } else if (item.due > input.date) {
      issues.push({
        severity: 'critical',
        problem: `Checklist task "${item.task}" is due (${item.due}) after the event date (${input.date}).`,
        fix: `Move the due date to on or before ${input.date}.`,
      });
    }
  }

  return issues;
}

export function runCodeChecks(
  stepId: PlanStepId,
  output: unknown,
  input: EventInput
): ReviewIssue[] {
  switch (stepId) {
    case 'schedule':
      return runScheduleCodeChecks((output as ScheduleItem[]) ?? []);
    case 'budget':
      return runBudgetCodeChecks((output as BudgetItem[]) ?? [], input);
    case 'checklist':
      return runChecklistCodeChecks((output as ChecklistItem[]) ?? [], input);
  }
}
