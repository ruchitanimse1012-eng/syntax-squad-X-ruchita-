import type { BudgetItem, MistakeLogEntry, StepProgress } from '../engine/types';

export function todayLocalISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00`);
  return !Number.isNaN(parsed.getTime());
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

export function computeDurationLabel(start: string, end: string): string {
  const s = parseTimeToMinutes(start);
  const e = parseTimeToMinutes(end);
  if (s === null || e === null || e <= s) return '';
  const diff = e - s;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins} min`;
}

export function computeBudgetTotal(items: BudgetItem[]): number {
  return items.reduce(
    (acc, item) => acc + (Number.isFinite(item.amount) ? item.amount : 0),
    0
  );
}

export function computeReserveMetrics(
  items: BudgetItem[],
  budgetCap: number
): { hasReserveItem: boolean; reserveAmount: number; reservePct: number } {
  const reserveItems = items.filter((i) =>
    /(reserve|contingency|emergency|buffer)/i.test(`${i.category} ${i.note}`)
  );
  const reserveAmount = reserveItems.reduce(
    (acc, item) => acc + (Number.isFinite(item.amount) ? item.amount : 0),
    0
  );
  const reservePct = budgetCap > 0 ? (reserveAmount / budgetCap) * 100 : 0;
  return {
    hasReserveItem: reserveItems.length > 0,
    reserveAmount,
    reservePct,
  };
}

export function scaleBudgetItems(
  items: BudgetItem[],
  newTotalBudget: number
): BudgetItem[] {
  const target = Math.max(500, Math.round(newTotalBudget));
  if (items.length === 0) return [];

  const currentSum = items.reduce((acc, item) => acc + Math.max(0, item.amount), 0);
  if (currentSum <= 0) {
    const even = Math.floor(target / items.length);
    let running = 0;
    return items.map((item, idx) => {
      const amount = idx === items.length - 1 ? target - running : even;
      running += amount;
      return { ...item, amount };
    });
  }

  let running = 0;
  return items.map((item, idx) => {
    const isLast = idx === items.length - 1;
    const ratio = Math.max(0, item.amount) / currentSum;
    const amount = isLast ? target - running : Math.round(target * ratio);
    running += amount;
    return { ...item, amount };
  });
}

export function computeHealthScore(
  progress: StepProgress[],
  mistakes: MistakeLogEntry[],
  hasMastermindPlan: boolean
): number {
  let score = hasMastermindPlan ? 16 : 0;

  for (const step of progress) {
    if (step.round > 0) score += 14;
    if (step.status === 'passed') score += 14;
  }

  for (const m of mistakes) {
    if (m.status === 'open' || m.status === 'needs_human_attention') {
      if (m.severity === 'critical') score -= 12;
      else if (m.severity === 'major') score -= 8;
      else score -= 3;
    }
  }

  return Math.max(0, Math.min(100, score));
}
