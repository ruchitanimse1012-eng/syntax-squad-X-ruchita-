import {
  computeBudgetTotal,
  computeDurationLabel,
  computeHealthScore,
  computeReserveMetrics,
  isValidISODate,
  parseTimeToMinutes,
  scaleBudgetItems,
  todayLocalISO,
} from '../src/lib/plan-math';
import {
  BudgetOutputSchema,
  ChecklistOutputSchema,
  DevilsAdvocateOutputSchema,
  MastermindOutputSchema,
  runBudgetCodeChecks,
  runChecklistCodeChecks,
  runScheduleCodeChecks,
  ScheduleOutputSchema,
  validateEventInput,
} from '../src/lib/validators';
import type { EventInput } from '../src/engine/types';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Validator test failed: ${msg}`);
}

function futureISO(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const validInput: EventInput = {
  eventType: 'PromptWars Hackathon',
  date: futureISO(14),
  budget: 100000,
  guests: 80,
  notes: 'Vegan meals and live projector',
};

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
}

// 1-4: Input validation
test('rejects empty eventType', () => {
  let threw = false;
  try { validateEventInput({ ...validInput, eventType: '   ' }); } catch { threw = true; }
  assert(threw, 'empty eventType');
});
test('rejects past date', () => {
  let threw = false;
  try { validateEventInput({ ...validInput, date: '2020-01-01' }); } catch { threw = true; }
  assert(threw, 'past date');
});
test('rejects budget <= 0', () => {
  let threw = false;
  try { validateEventInput({ ...validInput, budget: 0 }); } catch { threw = true; }
  assert(threw, 'budget <= 0');
});
test('rejects guests <= 0', () => {
  let threw = false;
  try { validateEventInput({ ...validInput, guests: -5 }); } catch { threw = true; }
  assert(threw, 'guests <= 0');
});
test('accepts valid future input', () => {
  validateEventInput(validInput);
});

// 6-10: Math & date helpers
test('todayLocalISO returns YYYY-MM-DD', () => {
  assert(isValidISODate(todayLocalISO()), 'todayLocalISO format');
});
test('parseTimeToMinutes parses 24h HH:MM and rejects invalid', () => {
  assert(parseTimeToMinutes('09:30') === 570, '09:30 -> 570');
  assert(parseTimeToMinutes('25:00') === null, '25:00 invalid');
});
test('computeDurationLabel formats minutes and hours', () => {
  assert(computeDurationLabel('09:00', '10:30') === '1h 30m', '1h 30m');
  assert(computeDurationLabel('10:00', '09:00') === '', 'invalid reversed range');
});
test('computeBudgetTotal sums items', () => {
  assert(computeBudgetTotal([{ category: 'A', amount: 40000, note: '' }, { category: 'B', amount: 60000, note: '' }]) === 100000, 'sum 100000');
});
test('scaleBudgetItems preserves exact target sum', () => {
  const scaled = scaleBudgetItems(
    [{ category: 'Venue', amount: 50000, note: '' }, { category: 'Reserve', amount: 10000, note: '' }],
    120000
  );
  assert(computeBudgetTotal(scaled) === 120000, 'scaled sum 120000');
});

// 11-16: Schedule, Budget, Checklist code checks
test('schedule check flags empty schedule', () => {
  assert(runScheduleCodeChecks([]).length === 1, 'empty schedule');
});
test('schedule check flags end <= start', () => {
  assert(runScheduleCodeChecks([{ start: '10:00', end: '09:00', title: 'X', owner: 'Ops' }]).length > 0, 'end <= start');
});
test('schedule check flags overlapping items', () => {
  assert(
    runScheduleCodeChecks([
      { start: '09:00', end: '10:00', title: 'A', owner: 'Ops' },
      { start: '09:45', end: '11:00', title: 'B', owner: 'Ops' },
    ]).length > 0,
    'overlap'
  );
});
test('schedule check passes valid non-overlapping items', () => {
  assert(
    runScheduleCodeChecks([
      { start: '09:00', end: '10:00', title: 'A', owner: 'Ops' },
      { start: '10:00', end: '11:00', title: 'B', owner: 'Ops' },
    ]).length === 0,
    'valid schedule'
  );
});
test('budget check flags negative, over-budget, and missing reserve', () => {
  assert(runBudgetCodeChecks([{ category: 'A', amount: -10, note: '' }], validInput).length >= 2, 'negative + missing reserve');
  assert(runBudgetCodeChecks([{ category: 'Venue', amount: 110000, note: '' }], validInput).length >= 2, 'over budget + missing reserve');
});
test('budget check passes valid split with 8% reserve', () => {
  const { reservePct } = computeReserveMetrics([{ category: 'Contingency Reserve', amount: 8000, note: '' }], 100000);
  assert(reservePct === 8, 'reserve 8%');
  assert(
    runBudgetCodeChecks(
      [
        { category: 'Venue', amount: 92000, note: '' },
        { category: 'Contingency Reserve', amount: 8000, note: '' },
      ],
      validInput
    ).length === 0,
    'valid budget'
  );
});
test('checklist check flags missing owner and late due date', () => {
  assert(runChecklistCodeChecks([{ task: 'Test', owner: '', due: futureISO(30) }], validInput).length === 2, 'missing owner + due > event');
});
test('checklist check passes valid tasks', () => {
  assert(runChecklistCodeChecks([{ task: 'Lock venue', owner: 'Ops', due: futureISO(5) }], validInput).length === 0, 'valid checklist');
});

// 19-21: Zod schema validation & Health Score
test('zod schemas validate valid agent JSON and reject malformed output', () => {
  assert(MastermindOutputSchema.safeParse({ steps: [{ id: 'schedule', instruction: 'Do it', rules: ['r1'] }] }).success, 'mastermind valid');
  assert(!ScheduleOutputSchema.safeParse({ items: [] }).success, 'empty schedule items rejected');
  assert(!BudgetOutputSchema.safeParse({ items: [{ category: 'A', amount: 'bad' }] }).success, 'non-numeric amount rejected');
  assert(ChecklistOutputSchema.safeParse({ items: [{ task: 'T', owner: 'O', due: validInput.date }] }).success, 'checklist valid');
  assert(DevilsAdvocateOutputSchema.safeParse({ verdict: 'pass', issues: [] }).success, 'devil valid');
});
test('computeHealthScore returns 100 when all 3 steps passed with 0 open issues', () => {
  const score = computeHealthScore(
    [
      { id: 'schedule', title: 'Schedule', instruction: '', rules: [], round: 2, maxRounds: 3, status: 'passed', needsHumanAttention: false },
      { id: 'budget', title: 'Budget', instruction: '', rules: [], round: 2, maxRounds: 3, status: 'passed', needsHumanAttention: false },
      { id: 'checklist', title: 'Checklist', instruction: '', rules: [], round: 2, maxRounds: 3, status: 'passed', needsHumanAttention: false },
    ],
    [],
    true
  );
  assert(score === 100, `expected 100, got ${score}`);
});

console.log(`VALIDATOR_TESTS_PASSED (${passed} tests)`);
