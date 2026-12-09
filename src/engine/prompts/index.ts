import { DEVILS_ADVOCATE_PROMPT } from './devilsAdvocate';
import { MASTERMIND_PROMPT } from './mastermind';
import { WORKHORSE_PROMPT } from './workhorse';
import type { AgentRole, EventInput, PlanStepId } from '../types';

export { MASTERMIND_PROMPT } from './mastermind';
export { WORKHORSE_PROMPT } from './workhorse';
export { DEVILS_ADVOCATE_PROMPT } from './devilsAdvocate';

export const STEP_ORDER: PlanStepId[] = ['schedule', 'budget', 'checklist'];

export const STEP_TITLES: Record<PlanStepId, string> = {
  schedule: 'Schedule',
  budget: 'Budget',
  checklist: 'Checklist',
};

export const MAX_REWORK_ROUNDS = 3;

export interface AgentPromptSpec {
  role: AgentRole;
  name: string;
  tagline: string;
  systemPrompt: string;
  outputSchema: string;
}

export const AGENT_PROMPTS: Record<AgentRole, AgentPromptSpec> = {
  mastermind: {
    role: 'mastermind',
    name: 'The Mastermind',
    tagline: 'Event planning lead',
    systemPrompt: MASTERMIND_PROMPT,
    outputSchema:
      '{ "steps": [ { "id": "schedule", "instruction": "", "rules": [""] } ] }',
  },
  workhorse: {
    role: 'workhorse',
    name: 'The Workhorse',
    tagline: 'Step execution producer',
    systemPrompt: WORKHORSE_PROMPT,
    outputSchema: 'Step-specific JSON { "items": [...] }',
  },
  devils_advocate: {
    role: 'devils_advocate',
    name: "Devil's Advocate",
    tagline: 'Critical risk reviewer',
    systemPrompt: DEVILS_ADVOCATE_PROMPT,
    outputSchema:
      '{ "verdict": "pass", "issues": [ { "severity": "critical|major|minor", "problem": "", "fix": "" } ] }',
  },
};

export function getWorkhorseSchemaForStep(stepId: PlanStepId): string {
  switch (stepId) {
    case 'schedule':
      return '{ "items": [ { "start": "09:00", "end": "10:00", "title": "", "owner": "" } ] }';
    case 'budget':
      return '{ "items": [ { "category": "", "amount": 0, "note": "" } ] }';
    case 'checklist':
      return '{ "items": [ { "task": "", "owner": "", "due": "YYYY-MM-DD" } ] }';
  }
}

export interface SamplePreset {
  id: string;
  label: string;
  input: EventInput;
}

function futureDate(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const SAMPLE_EVENTS: SamplePreset[] = [
  {
    id: 'hackathon',
    label: 'PromptWars Hackathon',
    input: {
      eventType: 'AI Hackathon & Demo Night',
      date: futureDate(14),
      budget: 180000,
      guests: 120,
      notes:
        '12-hour sprint with judging demos, vegetarian & vegan meals, live projector A/V.',
    },
  },
  {
    id: 'offsite',
    label: 'Startup Team Offsite',
    input: {
      eventType: 'Annual Team Offsite & Workshop',
      date: futureDate(30),
      budget: 250000,
      guests: 45,
      notes: 'Full-day strategy sessions, breakout tables, evening dinner mixer.',
    },
  },
  {
    id: 'birthday',
    label: 'Rooftop Milestone Party',
    input: {
      eventType: '30th Birthday Rooftop Celebration',
      date: futureDate(45),
      budget: 85000,
      guests: 50,
      notes: 'Evening rooftop venue, acoustic DJ set, weather backup plan needed.',
    },
  },
];
