import type { ApprovedOutputs, EventInput } from '../engine/types';

export function buildGuestInviteDraft(
  input: EventInput,
  approved: Required<ApprovedOutputs>
): { subject: string; body: string } {
  const firstItem = approved.schedule[0];
  const lastItem = approved.schedule[approved.schedule.length - 1];
  const guestFacingStart =
    approved.schedule.find((s) => !/(setup|load-in|soundcheck|rigging)/i.test(s.title)) ??
    firstItem;

  const startTime = guestFacingStart?.start ?? '09:00';
  const endTime = lastItem?.end ?? '18:00';

  const highlights = approved.schedule
    .filter(
      (s) => !/(setup|load-in|soundcheck|rigging|teardown|reset)/i.test(s.title)
    )
    .slice(0, 4)
    .map((s) => `• ${s.start} – ${s.title}`)
    .join('\n');

  const dietaryPrompt = /(veg|vegan|dietary|allergen)/i.test(input.notes)
    ? 'Please share any dietary preferences or allergies when you RSVP.'
    : 'Let us know if you have any dietary or accessibility requirements.';

  const subject = `You're Invited: ${input.eventType} on ${input.date}`;
  const body = [
    `Hi everyone,`,
    ``,
    `You're invited to *${input.eventType}*!`,
    ``,
    `📅 Date: ${input.date}`,
    `⏰ Time: ${startTime} – ${endTime}`,
    `👥 Expected Guests: ~${input.guests}`,
    ``,
    highlights ? `Highlights:\n${highlights}\n` : '',
    input.notes.trim() ? `Notes: ${input.notes.trim()}\n` : '',
    `${dietaryPrompt}`,
    ``,
    `Looking forward to seeing you there!`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  return { subject, body };
}

export function buildVendorBriefDraft(
  input: EventInput,
  approved: Required<ApprovedOutputs>
): string {
  const firstStart = approved.schedule[0]?.start ?? '08:00';
  const lastEnd = approved.schedule[approved.schedule.length - 1]?.end ?? '21:00';

  const budgetLines = approved.budget
    .map(
      (b) =>
        `- ${b.category}: ₹${b.amount.toLocaleString('en-IN')}${b.note ? ` (${b.note})` : ''}`
    )
    .join('\n');

  const keyBlocks = approved.schedule
    .map((s) => `- ${s.start}–${s.end}: ${s.title} [Owner: ${s.owner}]`)
    .join('\n');

  return [
    `VENDOR & OPERATIONS BRIEF — ${input.eventType}`,
    `Event Date: ${input.date}`,
    `Headcount: ${input.guests} guests`,
    `Total Budget Cap: ₹${input.budget.toLocaleString('en-IN')}`,
    `Site Access Window: ${firstStart} to ${lastEnd}`,
    input.notes.trim() ? `Special Requirements: ${input.notes.trim()}` : '',
    '',
    'ALLOCATED BUDGET:',
    budgetLines,
    '',
    'RUN OF SHOW:',
    keyBlocks,
  ]
    .filter(Boolean)
    .join('\n');
}
