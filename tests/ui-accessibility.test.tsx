import { fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import { AgentConfigModal } from '../src/components/AgentConfigModal';
import { ResultScreen } from '../src/components/ResultScreen';
import { StartScreen } from '../src/components/StartScreen';
import { WorkingScreen } from '../src/components/WorkingScreen';
import { SAMPLE_EVENTS } from '../src/engine/prompts';

async function expectNoAxeViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container, {
    rules: {
      // SVG donut chart uses interactive hover circles; color-contrast is verified manually for light theme
      'color-contrast': { enabled: true },
    },
  });
  expect(results.violations).toEqual([]);
}

describe('UI components and axe accessibility checks', () => {
  const input = SAMPLE_EVENTS[0].input;
  const approved = {
    schedule: [
      { start: '08:00', end: '09:00', title: 'Setup & Soundcheck', owner: 'Ops' },
      { start: '09:00', end: '12:00', title: 'Opening & Sprint', owner: 'Lead' },
    ],
    budget: [
      { category: 'Venue & Food', amount: 162000, note: 'Catering + hall' },
      { category: 'Contingency Reserve', amount: 18000, note: '10% reserve' },
    ],
    checklist: [{ task: 'Lock venue', owner: 'Ops Lead', due: input.date }],
  };

  it('renders StartScreen with labelled controls and passes axe', async () => {
    const onStart = vi.fn();
    const { container } = render(
      <StartScreen
        input={input}
        engineMode="demo_backup"
        savedPlans={[]}
        onChange={vi.fn()}
        onStart={onStart}
        onOpenSaved={vi.fn()}
        onDeleteSaved={vi.fn()}
      />
    );

    expect(screen.getByLabelText(/Event type/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Guests/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Budget/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Plan my event/i }));
    expect(onStart).toHaveBeenCalledTimes(1);

    await expectNoAxeViolations(container);
  });

  it('renders WorkingScreen with live Health Score and debate messages and passes axe', async () => {
    const { container } = render(
      <WorkingScreen
        input={input}
        engineMode="demo_backup"
        activeAgent="devils_advocate"
        agentMessages={{
          mastermind: 'Steps assigned',
          workhorse: 'Submitted Schedule v1',
          devils_advocate: 'Checking timings',
        }}
        steps={[
          {
            id: 'schedule',
            title: 'Schedule',
            instruction: 'Plan day',
            rules: ['No overlaps'],
            round: 1,
            maxRounds: 3,
            status: 'rework',
            needsHumanAttention: false,
          },
        ]}
        events={[
          {
            agent: 'devils_advocate',
            step: 'schedule',
            round: 1,
            status: 'rework',
            message: 'Overlap detected',
            time: '10:00:00',
          },
        ]}
        health={{ score: 44, delta: 30, reason: 'Fixes verified' }}
        isRunning={true}
        onAbort={vi.fn()}
      />
    );

    expect(screen.getByText(/44/)).toBeInTheDocument();
    expect(screen.getByText(/Overlap detected/i)).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('renders ResultScreen tabs, inline validation, approval bar, and passes axe', async () => {
    const onApprove = vi.fn();
    const onUpdateApproved = vi.fn();

    const { container } = render(
      <ResultScreen
        input={input}
        engineMode="demo_backup"
        approved={approved}
        flaggedSteps={[]}
        mistakes={[
          {
            id: 'm1',
            stepId: 'schedule',
            stepTitle: 'Schedule',
            round: 1,
            source: 'code_checks',
            severity: 'critical',
            problem: 'Overlap',
            fix: 'Shift block',
            status: 'fixed',
          },
        ]}
        events={[]}
        health={{ score: 100, delta: 28, reason: 'All passed' }}
        checkedTasks={{}}
        isFinalApproved={false}
        onToggleTask={vi.fn()}
        onUpdateApproved={onUpdateApproved}
        onApplyWhatIfScale={vi.fn()}
        onApprove={onApprove}
        onRequestRevision={vi.fn()}
        onPlanAnother={vi.fn()}
      />
    );

    // Switch through tabs with click
    fireEvent.click(screen.getByRole('tab', { name: /Budget/i }));
    expect(screen.getByText(/What-If Guest & Budget Simulator/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Checklist/i }));
    expect(screen.getByText(/Lock venue/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Invites & Brief/i }));
    expect(screen.getByText(/Guest Invitation Draft/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Approve$/i }));
    expect(onApprove).toHaveBeenCalledTimes(1);

    await expectNoAxeViolations(container);
  });

  it('renders AgentConfigModal dialog with Escape key close and passes axe', async () => {
    const onClose = vi.fn();
    const { container } = render(
      <AgentConfigModal
        open={true}
        config={{
          mode: 'demo_backup',
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          simulateMaxRoundsHit: false,
        }}
        onClose={onClose}
        onChange={vi.fn()}
      />
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    await expectNoAxeViolations(container);
  });
});
