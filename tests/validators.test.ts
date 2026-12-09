import { describe, expect, it } from 'vitest';
import { TtlCache, buildCacheKey } from '../src/lib/cache';
import { toErrorMessage } from '../src/lib/errors';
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
import { SlidingWindowRateLimiter } from '../src/lib/rateLimit';
import {
  MastermindOutputSchema,
  runBudgetCodeChecks,
  runChecklistCodeChecks,
  runCodeChecks,
  runScheduleCodeChecks,
  ScheduleOutputSchema,
  validateEventInput,
} from '../src/lib/validators';
import { buildEventIcsContent } from '../src/utils/exportIcs';
import {
  buildGuestInviteDraft,
  buildVendorBriefDraft,
} from '../src/utils/shareTemplates';
import {
  deleteSavedPlan,
  loadSavedPlans,
  upsertSavedPlan,
} from '../src/utils/savedPlans';
import { runCodeChecks as engineRunCodeChecks } from '../src/engine/codeChecks';
import { validateEventInput as engineValidateInput } from '../src/engine/validation';
import { scaleBudgetItems as utilScaleBudget } from '../src/utils/budgetScaler';
import { SAMPLE_EVENTS } from '../src/engine/prompts';

function futureISO(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

describe('validators and math helpers', () => {
  const validInput = {
    eventType: 'PromptWars Hackathon',
    date: futureISO(15),
    budget: 150000,
    guests: 100,
    notes: 'Vegan catering and live projector',
  };

  it('rejects empty eventType, invalid date, past date, and non-positive budget/guests', () => {
    expect(() => validateEventInput({ ...validInput, eventType: '  ' })).toThrow(
      /Event type/i
    );
    expect(() => validateEventInput({ ...validInput, date: '2026-99-99' })).toThrow(
      /valid event date/i
    );
    expect(() => validateEventInput({ ...validInput, date: '2020-01-01' })).toThrow(
      /past/i
    );
    expect(() => validateEventInput({ ...validInput, budget: 0 })).toThrow(/Budget/i);
    expect(() => validateEventInput({ ...validInput, guests: 0 })).toThrow(/Guests/i);
  });

  it('handles huge budgets cleanly in codeChecks and scaler', () => {
    const hugeInput = { ...validInput, budget: 1_000_000_000 };
    validateEventInput(hugeInput);

    const items = [
      { category: 'Venue & Prod', amount: 920_000_000, note: 'Main' },
      { category: 'Contingency Reserve', amount: 80_000_000, note: '8% reserve' },
    ];
    expect(runBudgetCodeChecks(items, hugeInput)).toEqual([]);

    const scaled = utilScaleBudget(items, 500_000_000);
    expect(computeBudgetTotal(scaled)).toBe(500_000_000);
    expect(scaleBudgetItems([], 1000)).toEqual([]);
    expect(
      scaleBudgetItems([{ category: 'A', amount: 0, note: '' }], 1000)[0].amount
    ).toBe(1000);
    engineValidateInput(hugeInput);
    expect(engineRunCodeChecks('budget', items, hugeInput)).toEqual([]);
  });

  it('validates schedule format, reversed times, and overlaps', () => {
    expect(runScheduleCodeChecks([])).toHaveLength(1);
    expect(
      runScheduleCodeChecks([
        { start: 'bad', end: '10:00', title: 'Bad', owner: 'Ops' },
        { start: '11:00', end: '10:00', title: 'Reversed', owner: 'Ops' },
      ])
    ).toHaveLength(2);
    expect(
      runScheduleCodeChecks([
        { start: '09:00', end: '10:30', title: 'Keynote', owner: 'Host' },
        { start: '10:00', end: '11:00', title: 'Workshop', owner: 'Lead' },
      ])
    ).toHaveLength(1);
    expect(
      runScheduleCodeChecks([
        { start: '09:00', end: '10:00', title: 'Keynote', owner: 'Host' },
        { start: '10:00', end: '11:00', title: 'Workshop', owner: 'Lead' },
      ])
    ).toEqual([]);
  });

  it('validates budget negative amounts, cap overruns, and reserve bounds', () => {
    expect(runBudgetCodeChecks([], validInput)).toHaveLength(1);
    expect(
      runBudgetCodeChecks([{ category: 'Venue', amount: -100, note: '' }], validInput)
        .length
    ).toBeGreaterThanOrEqual(2);
    expect(
      runBudgetCodeChecks(
        [
          { category: 'Venue', amount: 160000, note: '' },
          { category: 'Reserve', amount: 10000, note: '' },
        ],
        validInput
      )
    ).toHaveLength(1);
    expect(
      computeReserveMetrics([{ category: 'Reserve', amount: 12000, note: '' }], 150000)
        .reservePct
    ).toBe(8);
  });

  it('validates checklist owners and due dates', () => {
    expect(runChecklistCodeChecks([], validInput)).toHaveLength(1);
    expect(
      runChecklistCodeChecks(
        [{ task: 'Print badges', owner: '', due: 'not-a-date' }],
        validInput
      )
    ).toHaveLength(2);
    expect(
      runChecklistCodeChecks(
        [{ task: 'Print badges', owner: 'Ops', due: futureISO(30) }],
        validInput
      )
    ).toHaveLength(1);
    expect(
      runCodeChecks(
        'checklist',
        [{ task: 'Lock venue', owner: 'Ops', due: futureISO(5) }],
        validInput
      )
    ).toEqual([]);
  });

  it('computes time, duration, health score, and error formatting', () => {
    expect(isValidISODate(todayLocalISO())).toBe(true);
    expect(parseTimeToMinutes('14:45')).toBe(885);
    expect(computeDurationLabel('09:00', '11:00')).toBe('2h');
    expect(computeDurationLabel('09:00', '09:45')).toBe('45 min');
    expect(toErrorMessage(new Error('Boom'))).toBe('Boom');
    expect(toErrorMessage('non-error', 'Fallback')).toBe('Fallback');

    const score = computeHealthScore(
      [
        {
          id: 'schedule',
          title: 'Schedule',
          instruction: '',
          rules: [],
          round: 1,
          maxRounds: 3,
          status: 'passed',
          needsHumanAttention: false,
        },
      ],
      [
        {
          id: '1',
          stepId: 'budget',
          stepTitle: 'Budget',
          round: 1,
          source: 'code_checks',
          severity: 'critical',
          problem: 'Over cap',
          fix: 'Trim',
          status: 'open',
        },
      ],
      true
    );
    expect(score).toBe(32);
  });

  it('validates Zod schemas for LLM outputs', () => {
    expect(
      MastermindOutputSchema.safeParse({
        steps: [{ id: 'schedule', instruction: 'Plan day', rules: ['No overlaps'] }],
      }).success
    ).toBe(true);
    expect(ScheduleOutputSchema.safeParse({ items: [] }).success).toBe(false);
  });

  it('caches values with TTL and enforces rate limit buckets', () => {
    const cache = new TtlCache<number>(1000, 2);
    const k1 = buildCacheKey({ a: 1 });
    cache.set(k1, 42);
    expect(cache.get(k1)).toBe(42);
    cache.set('k2', 2);
    cache.set('k3', 3);
    expect(cache.size()).toBe(2);
    cache.clear();
    expect(cache.size()).toBe(0);

    const limiter = new SlidingWindowRateLimiter(60_000, 2);
    expect(limiter.check('ip1', 1000).allowed).toBe(true);
    expect(limiter.check('ip1', 1001).allowed).toBe(true);
    const blocked = limiter.check('ip1', 1002);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    limiter.reset();
  });

  it('exports ICS, invite/vendor drafts, and savedPlans CRUD', () => {
    const preset = SAMPLE_EVENTS[0].input;
    const approved = {
      schedule: [{ start: '09:00', end: '10:00', title: 'Kickoff', owner: 'Host' }],
      budget: [{ category: 'Contingency Reserve', amount: 18000, note: '10%' }],
      checklist: [{ task: 'Confirm mics', owner: 'Tech', due: preset.date }],
    };

    const ics = buildEventIcsContent(preset, approved.schedule);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(buildGuestInviteDraft(preset, approved).body).toContain(preset.eventType);
    expect(buildVendorBriefDraft(preset, approved)).toContain('RUN OF SHOW:');

    upsertSavedPlan({
      id: 'p1',
      savedAt: new Date().toISOString(),
      input: preset,
      plan: { steps: [] },
      approved,
      flaggedSteps: [],
      mistakes: [],
      events: [],
      health: { score: 100, delta: 0, reason: 'Done' },
      checkedTasks: { 0: true },
      engineMode: 'demo_backup',
      isFinalApproved: true,
    });
    expect(loadSavedPlans()).toHaveLength(1);
    expect(deleteSavedPlan('p1')).toHaveLength(0);
  });
});
