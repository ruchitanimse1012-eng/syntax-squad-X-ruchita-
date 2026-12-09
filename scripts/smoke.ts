import { runEngineWorkflow, runRevisionWorkflow } from '../src/engine/orchestrator';
import { SAMPLE_EVENTS } from '../src/engine/prompts';
import { buildEventIcsContent } from '../src/utils/exportIcs';
import { buildEventPlanPdf } from '../src/utils/exportPdf';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Smoke test failed: ${msg}`);
}

async function main() {
  const input = SAMPLE_EVENTS[0].input;
  const events: string[] = [];

  // 1. Offline backup workflow
  const res = await runEngineWorkflow(
    input,
    {
      mode: 'demo_backup',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      simulateMaxRoundsHit: false,
    },
    {
      onEvent: (e) => events.push(`${e.agent}:${e.status}`),
      onStepsProgress: () => {},
      onMistakesChange: () => {},
      onApprovedPartial: () => {},
    }
  );

  assert(res.flaggedSteps.length === 0, 'expected 0 flagged steps');
  assert(res.health.score === 100, `expected score 100, got ${res.health.score}`);
  assert(res.mistakes.length > 0 && res.mistakes.every((m) => m.status === 'fixed'), 'all mistakes fixed');

  // 2. Max 3 rounds cap test
  const capped = await runEngineWorkflow(
    input,
    {
      mode: 'demo_backup',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      simulateMaxRoundsHit: true,
    },
    {
      onEvent: () => {},
      onStepsProgress: () => {},
      onMistakesChange: () => {},
      onApprovedPartial: () => {},
    }
  );
  assert(capped.flaggedSteps.includes('budget'), 'budget flagged at 3 rounds');

  // 3. Targeted revision workflow
  const revised = await runRevisionWorkflow(
    {
      input,
      config: {
        mode: 'demo_backup',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        simulateMaxRoundsHit: false,
      },
      plan: res.plan,
      currentApproved: res.approved,
      currentMistakes: res.mistakes,
      currentFlagged: res.flaggedSteps,
      stepId: 'budget',
      comment: 'Prioritize vegan snacks',
    },
    {
      onEvent: () => {},
      onStepsProgress: () => {},
      onMistakesChange: () => {},
      onApprovedPartial: () => {},
    }
  );
  assert(revised.health.score === 100, 'revised plan health score 100');

  // 4. Exports check
  const pdf = buildEventPlanPdf({
    input,
    approved: res.approved,
    mistakes: res.mistakes,
    health: res.health,
    engineMode: 'demo_backup',
    checkedTasks: { 0: true },
  }).output();
  assert(pdf.startsWith('%PDF-'), 'valid PDF header');

  const ics = buildEventIcsContent(input, res.approved.schedule);
  assert(ics.includes('BEGIN:VCALENDAR') && ics.includes('BEGIN:VEVENT'), 'valid ICS');

  console.log('SMOKE_TEST_PASSED', {
    eventsCount: events.length,
    mistakesFixed: res.mistakes.length,
    pdfBytes: pdf.length,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
