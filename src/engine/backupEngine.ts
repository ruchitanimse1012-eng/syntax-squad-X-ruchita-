import { todayLocalISO } from './validation';
import type {
  ApprovedOutputs,
  BudgetItem,
  ChecklistItem,
  DevilsAdvocateOutput,
  EventInput,
  MastermindOutput,
  MastermindStep,
  PlanStepId,
  ReviewIssue,
  ScheduleItem,
} from './types';

function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function clampDueDate(eventDate: string, daysBefore: number): string {
  const today = todayLocalISO();
  const target = new Date(`${eventDate}T00:00:00`);
  target.setDate(target.getDate() - daysBefore);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  const candidate = `${y}-${m}-${d}`;
  if (candidate < today) return today <= eventDate ? today : eventDate;
  if (candidate > eventDate) return eventDate;
  return candidate;
}

export function backupMastermind(input: EventInput): MastermindOutput {
  const perGuest = Math.max(1, Math.round(input.budget / Math.max(1, input.guests)));
  const minReserve = Math.ceil(input.budget * 0.05);
  const maxReserve = Math.floor(input.budget * 0.1);

  return {
    steps: [
      {
        id: 'schedule',
        instruction: `Create a non-overlapping run-of-show (HH:MM 24h) for "${input.eventType}" on ${input.date} serving ${input.guests} guests.${input.notes ? ` Account for notes: ${input.notes}` : ''}`,
        rules: [
          'Every item must use 24h HH:MM with end time strictly after start time.',
          'No two schedule items may overlap.',
          'Include a pre-doors setup and A/V soundcheck block before guests arrive.',
          'Include a closing teardown / load-out window.',
        ],
      },
      {
        id: 'budget',
        instruction: `Allocate up to ${formatINR(input.budget)} (~${formatINR(perGuest)}/guest) for ${input.guests} guests across venue, catering, A/V, decor, staffing, and contingency reserve.`,
        rules: [
          'All amounts must be non-negative INR integers.',
          `Total spend must not exceed ${formatINR(input.budget)}.`,
          `Include a 5% to 10% Contingency Reserve (${formatINR(minReserve)} to ${formatINR(maxReserve)}).`,
          'Reflect the schedule programming and guest count in catering and staffing allocations.',
        ],
      },
      {
        id: 'checklist',
        instruction: `Build an execution checklist for "${input.eventType}" on ${input.date} aligned with the approved schedule and budget.`,
        rules: [
          'Every task must have a clear owner.',
          `Every task must have a due date on or before ${input.date}.`,
          `Include dietary & accessibility tracking for ${input.guests} guests.`,
          'Include a safety, power/A-V backup, or weather contingency check.',
        ],
      },
    ],
  };
}

function isEveningOrParty(eventType: string): boolean {
  return /(party|birthday|wedding|reception|gala|mixer)/i.test(eventType);
}

function isHackathonOrSprint(eventType: string): boolean {
  return /(hackathon|sprint|code|promptwar)/i.test(eventType);
}

function buildSchedule(
  input: EventInput,
  issues: ReviewIssue[],
  round: number
): ScheduleItem[] {
  const hackathon = isHackathonOrSprint(input.eventType);
  const evening = isEveningOrParty(input.eventType);
  const hasRevisionComment = issues.some(
    (i) => !/overlap|setup|soundcheck|end time|after/i.test(i.problem)
  );
  const revisionNote = hasRevisionComment
    ? ` (${issues[0]?.problem.slice(0, 40)})`
    : '';

  // Round 1 intentionally creates an overlap + missing setup buffer so codeChecks + Devil catch & fix it
  if (round === 1 && issues.length === 0) {
    if (evening) {
      return [
        {
          start: '18:00',
          end: '19:00',
          title: `Guest Arrival & Welcome Drinks (${input.guests} guests)`,
          owner: 'Hospitality Host',
        },
        {
          start: '18:45',
          end: '19:45',
          title: 'Icebreakers & Photo Booth',
          owner: 'Event Coordinator',
        },
        {
          start: '19:45',
          end: '21:00',
          title: 'Dinner & Appetizer Service',
          owner: 'Catering Captain',
        },
        {
          start: '21:00',
          end: '22:30',
          title: 'Music Set & Celebration Highlight',
          owner: 'Entertainment Lead',
        },
      ];
    }
    if (hackathon) {
      return [
        {
          start: '09:00',
          end: '10:00',
          title: `Check-In & Breakfast (${input.guests} guests)`,
          owner: 'Registration Lead',
        },
        {
          start: '09:45',
          end: '10:30',
          title: 'Opening Keynote & Rules Briefing',
          owner: 'MC / Host',
        },
        {
          start: '10:30',
          end: '13:30',
          title: 'Build Sprint Block 1',
          owner: 'Tech Mentors',
        },
        {
          start: '13:30',
          end: '14:15',
          title: 'Lunch Service',
          owner: 'Catering Lead',
        },
        {
          start: '14:15',
          end: '18:00',
          title: 'Build Sprint Block 2 & Code Freeze',
          owner: 'Track Captains',
        },
        {
          start: '18:00',
          end: '19:30',
          title: 'Team Demos & Awards',
          owner: 'Stage Lead',
        },
      ];
    }
    return [
      {
        start: '09:00',
        end: '10:00',
        title: `Registration & Coffee (${input.guests} guests)`,
        owner: 'Welcome Desk',
      },
      {
        start: '09:45',
        end: '10:45',
        title: `${input.eventType} Kickoff Keynote`,
        owner: 'Program Lead',
      },
      {
        start: '10:45',
        end: '12:30',
        title: 'Interactive Workshop Tracks',
        owner: 'Facilitators',
      },
      {
        start: '12:30',
        end: '13:30',
        title: 'Networking Lunch',
        owner: 'Catering Lead',
      },
      {
        start: '13:30',
        end: '16:00',
        title: 'Afternoon Showcase & Closing',
        owner: 'Host Team',
      },
    ];
  }

  // Round 2+ (clean, non-overlapping, with setup & teardown buffers)
  if (evening) {
    return [
      {
        start: '16:45',
        end: '18:00',
        title: 'Venue Rigging, Setup & Soundcheck Buffer',
        owner: 'Event Producer',
      },
      {
        start: '18:00',
        end: '18:45',
        title: `Guest Arrival & Welcome Drinks (${input.guests} guests)`,
        owner: 'Hospitality Host',
      },
      {
        start: '18:45',
        end: '19:45',
        title: 'Icebreakers & Photo Moments',
        owner: 'Event Coordinator',
      },
      {
        start: '19:45',
        end: '21:00',
        title: `Dinner & Heavy Appetizers${revisionNote}`,
        owner: 'Catering Captain',
      },
      {
        start: '21:00',
        end: '21:30',
        title: 'Toasts & Highlight Moment',
        owner: 'MC / Host',
      },
      {
        start: '21:30',
        end: '23:00',
        title: 'Live Set & Social Mixer',
        owner: 'Entertainment Lead',
      },
      {
        start: '23:00',
        end: '23:45',
        title: 'Guest Farewell & Venue Teardown',
        owner: 'Event Producer',
      },
    ];
  }

  if (hackathon) {
    return [
      {
        start: '08:00',
        end: '09:00',
        title: 'Vendor Load-In, Wi-Fi & A/V Soundcheck Buffer',
        owner: 'Ops Producer',
      },
      {
        start: '09:00',
        end: '09:45',
        title: `Check-In, Badges & Breakfast (${input.guests} guests)`,
        owner: 'Registration Lead',
      },
      {
        start: '09:45',
        end: '10:15',
        title: `Opening Keynote & Rules Briefing${revisionNote}`,
        owner: 'MC / Host',
      },
      {
        start: '10:15',
        end: '13:30',
        title: 'Build Sprint Block 1 + Mentor Office Hours',
        owner: 'Tech Mentors',
      },
      {
        start: '13:30',
        end: '14:15',
        title: 'Lunch Service & Team Sync',
        owner: 'Catering Lead',
      },
      {
        start: '14:15',
        end: '18:00',
        title: 'Build Sprint Block 2 & Code Freeze Prep',
        owner: 'Track Captains',
      },
      {
        start: '18:00',
        end: '19:30',
        title: 'Live Team Demos & Judging',
        owner: 'Stage Lead',
      },
      {
        start: '19:30',
        end: '20:15',
        title: 'Awards & Closing Networking',
        owner: 'Host Team',
      },
      {
        start: '20:15',
        end: '21:00',
        title: 'Venue Teardown & Equipment Sign-Off',
        owner: 'Ops Producer',
      },
    ];
  }

  return [
    {
      start: '08:00',
      end: '09:00',
      title: 'Pre-Doors Setup, A/V Mic Check & Signage Buffer',
      owner: 'Ops Lead',
    },
    {
      start: '09:00',
      end: '09:45',
      title: `Doors Open & Registration (${input.guests} guests)`,
      owner: 'Welcome Desk',
    },
    {
      start: '09:45',
      end: '10:45',
      title: `${input.eventType} Kickoff Keynote${revisionNote}`,
      owner: 'Program Lead',
    },
    {
      start: '10:45',
      end: '12:15',
      title: 'Interactive Workshop & Breakouts',
      owner: 'Facilitators',
    },
    { start: '12:15', end: '13:15', title: 'Networking Lunch', owner: 'Catering Lead' },
    {
      start: '13:15',
      end: '15:30',
      title: 'Afternoon Showcase & Action Planning',
      owner: 'Program Lead',
    },
    {
      start: '15:30',
      end: '16:15',
      title: 'Closing Mixer & Feedback',
      owner: 'Host Team',
    },
    {
      start: '16:15',
      end: '17:00',
      title: 'Room Reset & Vendor Load-Out',
      owner: 'Ops Lead',
    },
  ];
}

function buildBudget(
  input: EventInput,
  approved: ApprovedOutputs,
  issues: ReviewIssue[],
  round: number
): BudgetItem[] {
  const total = Math.max(1, Math.round(input.budget));
  const perGuest = Math.round(total / Math.max(1, input.guests));
  const scheduleBlocks = approved.schedule?.length ?? 6;

  // Round 1 intentionally overshoots budget and omits the 5-10% contingency reserve
  if (round === 1 && issues.length === 0) {
    return [
      {
        category: 'Venue Rental & Utilities',
        amount: Math.round(total * 0.34),
        note: `Space rental for ${input.guests} guests.`,
      },
      {
        category: 'Food & Beverage Catering',
        amount: Math.round(total * 0.44),
        note: `Meals across ${scheduleBlocks} scheduled blocks.`,
      },
      {
        category: 'A/V, Stage & Tech',
        amount: Math.round(total * 0.14),
        note: 'Sound, projection, and lighting.',
      },
      {
        category: 'Decor, Signage & Staffing',
        amount: Math.round(total * 0.14),
        note: 'On-site crew and signage (exceeds cap, 0% reserve).',
      },
    ];
  }

  // Reconciled 100% split with 10% Contingency Reserve (within 5%-10% rule)
  const hasVegConstraint = /(veg|vegan|dietary|allergen)/i.test(input.notes);
  const hasAvConstraint = /(projector|a\/v|sound|mic|dj|stage)/i.test(input.notes);
  const allocations = [
    {
      category: 'Food & Beverage Catering',
      pct: 38,
      note: `~${formatINR(Math.round((total * 0.38) / Math.max(1, input.guests)))}/guest across ${scheduleBlocks} scheduled blocks${perGuest < 1200 ? ' (buffet format)' : ' (incl. service fee)'}${hasVegConstraint ? ' with dedicated veg/vegan stations.' : '.'}`,
    },
    {
      category: 'Venue Rental & Insurance',
      pct: 26,
      note: `Capacity confirmed for ${input.guests} guests including setup and teardown windows.`,
    },
    {
      category: 'A/V, Production & Wi-Fi',
      pct: 12,
      note: hasAvConstraint
        ? 'Dedicated projector, acoustic/mic setup, and technical support per brief notes.'
        : 'Redundant mics, projector, and technical support.',
    },
    {
      category: 'Decor, Badges & Signage',
      pct: 7,
      note: 'Wayfinding signage and tabletop setup.',
    },
    {
      category: 'Event Staffing & Security',
      pct: 7,
      note: 'Registration desk, floor runners, and cleanup crew.',
    },
    {
      category: 'Contingency Reserve',
      pct: 10,
      note: '10% emergency reserve within required 5%–10% policy.',
    },
  ];

  let running = 0;
  return allocations.map((row, idx) => {
    const isLast = idx === allocations.length - 1;
    const amount = isLast ? total - running : Math.round((total * row.pct) / 100);
    running += amount;
    return {
      category: row.category,
      amount,
      note:
        idx === 0 && issues.some((i) => !/reserve|exceeds|negative/i.test(i.problem))
          ? `${row.note} Updated per review note.`
          : row.note,
    };
  });
}

function buildChecklist(
  input: EventInput,
  approved: ApprovedOutputs,
  issues: ReviewIssue[],
  round: number
): ChecklistItem[] {
  const cateringAmount =
    approved.budget?.find((b) => /food|catering/i.test(b.category))?.amount ??
    Math.round(input.budget * 0.38);
  const firstStart = approved.schedule?.[0]?.start ?? '08:00';

  // Round 1 intentionally misses an owner & omits dietary/safety items
  if (round === 1 && issues.length === 0) {
    return [
      {
        task: `Lock venue contract for ${input.guests} guests on ${input.date}`,
        owner: 'Operations Lead',
        due: clampDueDate(input.date, 10),
      },
      {
        task: `Finalize catering menu within ${formatINR(cateringAmount)}`,
        owner: 'Catering Lead',
        due: clampDueDate(input.date, 7),
      },
      {
        task: `Send venue map and ${firstStart} arrival details to guests`,
        owner: '',
        due: clampDueDate(input.date, 5),
      },
      {
        task: 'Confirm A/V cables and run-of-show cue sheet',
        owner: 'Tech Lead',
        due: clampDueDate(input.date, 2),
      },
    ];
  }

  const items: ChecklistItem[] = [
    {
      task: `Lock venue contract for ${input.guests} guests on ${input.date}`,
      owner: 'Operations Lead',
      due: clampDueDate(input.date, 10),
    },
    {
      task: `Finalize catering menu within ${formatINR(cateringAmount)} allocation`,
      owner: 'Catering Lead',
      due: clampDueDate(input.date, 7),
    },
    {
      task: `Collect dietary allergies, vegan/GF counts & ADA needs from ${input.guests} guests`,
      owner: 'Hospitality Lead',
      due: clampDueDate(input.date, 6),
    },
    {
      task: `Send calendar invite and arrival guide for ${firstStart} ops call`,
      owner: 'Comms Lead',
      due: clampDueDate(input.date, 5),
    },
    {
      task: 'Confirm A/V equipment manifest, backup mics, and run-of-show cue sheet',
      owner: 'Tech Lead',
      due: clampDueDate(input.date, 2),
    },
    {
      task: /outdoor|rooftop/i.test(input.notes)
        ? 'Confirm indoor rain-backup venue & wind-safe decor anchors'
        : 'Verify emergency exits, first-aid kit, and backup hotspot/power strips',
      owner: 'Safety & Ops Lead',
      due: clampDueDate(input.date, 1),
    },
    {
      task: 'Set up registration desk, wayfinding signage, and host briefing',
      owner: 'Welcome Lead',
      due: clampDueDate(input.date, 0),
    },
  ];

  const customIssue = issues.find(
    (i) => !/owner|due|dietary|safety|backup|rain|first-aid/i.test(i.problem)
  );
  if (customIssue) {
    items.push({
      task: `Action revision note: ${customIssue.problem}`,
      owner: 'Event Lead',
      due: clampDueDate(input.date, 1),
    });
  }

  return items;
}

export function backupWorkhorse(
  step: MastermindStep,
  input: EventInput,
  approved: ApprovedOutputs,
  issues: ReviewIssue[],
  round: number
): ScheduleItem[] | BudgetItem[] | ChecklistItem[] {
  if (step.id === 'schedule') return buildSchedule(input, issues, round);
  if (step.id === 'budget') return buildBudget(input, approved, issues, round);
  return buildChecklist(input, approved, issues, round);
}

export function backupDevilsAdvocate(
  stepId: PlanStepId,
  input: EventInput,
  output: unknown,
  round: number,
  simulateMaxRoundsHit: boolean
): DevilsAdvocateOutput {
  if (simulateMaxRoundsHit && stepId === 'budget') {
    if (round < 3) {
      return {
        verdict: 'fail',
        issues: [
          {
            severity: 'major',
            problem: `Round ${round} audit: Service taxes and overtime staffing margin need extra cushion.`,
            fix: 'Rebalance catering and staffing margin before final sign-off.',
          },
        ],
      };
    }
    return {
      verdict: 'fail',
      issues: [
        {
          severity: 'major',
          problem:
            'Tight staffing vs decor margin remains after 3 rounds—requires human decision.',
          fix: 'Flagged for human attention at the approval gate.',
        },
      ],
    };
  }

  if (stepId === 'schedule') {
    const items = output as ScheduleItem[];
    const hasSetup = items.some((i) =>
      /(setup|load-in|soundcheck|buffer)/i.test(i.title)
    );
    if (!hasSetup) {
      return {
        verdict: 'fail',
        issues: [
          {
            severity: 'major',
            problem:
              'No pre-doors setup or A/V soundcheck buffer before guests arrive.',
            fix: 'Add a 60-minute setup & A/V soundcheck block before doors open.',
          },
        ],
      };
    }
    return { verdict: 'pass', issues: [] };
  }

  if (stepId === 'budget') {
    const items = output as BudgetItem[];
    const perGuest = input.budget / Math.max(1, input.guests);
    if (perGuest < 1200 && round === 2 && !items[0]?.note.includes('buffet')) {
      return {
        verdict: 'fail',
        issues: [
          {
            severity: 'major',
            problem: `Tight budget (${formatINR(perGuest)}/guest) may not support plated catering.`,
            fix: 'Clarify buffet/drop-off catering model in Food & Beverage note.',
          },
        ],
      };
    }
    return { verdict: 'pass', issues: [] };
  }

  // Checklist
  const items = output as ChecklistItem[];
  const issues: ReviewIssue[] = [];
  const hasDietary = items.some((i) => /(dietary|allerg|ada)/i.test(i.task));
  const hasSafety = items.some((i) =>
    /(rain|first-aid|backup|emergency)/i.test(i.task)
  );

  if (!hasDietary) {
    issues.push({
      severity: 'major',
      problem: `No task collects dietary restrictions or accessibility needs for ${input.guests} guests.`,
      fix: 'Add a dietary & ADA collection task before the event.',
    });
  }
  if (!hasSafety) {
    issues.push({
      severity: 'major',
      problem: 'Missing safety, power/A-V backup, or weather contingency task.',
      fix: 'Add a safety & backup readiness task.',
    });
  }

  return {
    verdict: issues.length > 0 ? 'fail' : 'pass',
    issues,
  };
}
