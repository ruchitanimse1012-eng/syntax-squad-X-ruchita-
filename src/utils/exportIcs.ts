import type { EventInput, ScheduleItem } from '../engine/types';

function toIcsDateTime(dateISO: string, hhmm: string): string {
  const datePart = dateISO.replace(/-/g, '');
  const [rawH = '09', rawM = '00'] = hhmm.split(':');
  const hh = rawH.padStart(2, '0');
  const mm = rawM.padStart(2, '0');
  return `${datePart}T${hh}${mm}00`;
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

export function buildEventIcsContent(
  input: EventInput,
  schedule: ScheduleItem[]
): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//The Agent Trio//AI Event Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  schedule.forEach((item, idx) => {
    const dtStart = toIcsDateTime(input.date, item.start);
    const dtEnd = toIcsDateTime(input.date, item.end);
    lines.push(
      'BEGIN:VEVENT',
      `UID:agent-trio-${input.date}-${idx}@local`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `SUMMARY:${escapeIcsText(`${input.eventType}: ${item.title}`)}`,
      `DESCRIPTION:${escapeIcsText(`Owner: ${item.owner} | Guests: ${input.guests}`)}`,
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadEventIcs(input: EventInput, schedule: ScheduleItem[]): void {
  const content = buildEventIcsContent(input, schedule);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const slug = input.eventType.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  a.download = `${slug || 'event'}-schedule.ics`;
  a.click();
  URL.revokeObjectURL(url);
}
