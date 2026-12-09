import { jsPDF } from 'jspdf';
import type {
  ApprovedOutputs,
  EngineMode,
  EventInput,
  HealthScoreState,
  MistakeLogEntry,
} from '../engine/types';

function formatPdfInr(amount: number): string {
  return `INR ${Math.round(amount).toLocaleString('en-IN')}`;
}

export function buildEventPlanPdf(params: {
  input: EventInput;
  approved: Required<ApprovedOutputs>;
  mistakes: MistakeLogEntry[];
  health: HealthScoreState;
  engineMode: EngineMode;
  checkedTasks: Record<number, boolean>;
}): jsPDF {
  const { input, approved, mistakes, health, engineMode, checkedTasks } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 18;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 278) {
      doc.addPage();
      y = 18;
    }
  };

  const addSectionTitle = (title: string) => {
    ensureSpace(14);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(234, 88, 12); // deep orange #EA580C
    doc.text(title, margin, y);
    y += 2;
    doc.setDrawColor(231, 229, 228);
    doc.line(margin, y, pageWidth - margin, y);
    y += 6;
    doc.setTextColor(28, 25, 23);
  };

  const addWrappedLine = (
    text: string,
    opts?: {
      bold?: boolean;
      size?: number;
      indent?: number;
      color?: [number, number, number];
    }
  ) => {
    const size = opts?.size ?? 10;
    const indent = opts?.indent ?? 0;
    doc.setFont('helvetica', opts?.bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const [r, g, b] = opts?.color ?? [41, 37, 36];
    doc.setTextColor(r, g, b);

    const lines = doc.splitTextToSize(text, contentWidth - indent) as string[];
    ensureSpace(lines.length * (size * 0.45) + 3);
    doc.text(lines, margin + indent, y);
    y += lines.length * (size * 0.45) + 1.8;
  };

  // Document Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(28, 25, 23);
  doc.text('The Agent Trio — Event Plan', margin, y);
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(87, 83, 78);
  const modeLabel =
    engineMode === 'demo_backup' ? 'Demo Mode (Sample Backup)' : 'Live AI Mode';
  doc.text(
    `${input.eventType} | Health Score: ${health.score}/100 | ${modeLabel}`,
    margin,
    y
  );
  y += 6;

  addWrappedLine(
    `Date: ${input.date}   |   Guests: ${input.guests}   |   Budget: ${formatPdfInr(input.budget)}`,
    { bold: true, size: 10 }
  );
  if (input.notes.trim()) {
    addWrappedLine(`Notes: ${input.notes.trim()}`, { size: 9.5, color: [87, 83, 78] });
  }

  // 1. Schedule
  addSectionTitle('1. Event Schedule');
  for (const item of approved.schedule) {
    addWrappedLine(`${item.start} - ${item.end}  |  ${item.title}  (${item.owner})`, {
      size: 10,
    });
  }

  // 2. Budget Split
  addSectionTitle('2. Budget Allocation');
  const budgetTotal = Math.max(
    1,
    approved.budget.reduce((acc, b) => acc + b.amount, 0)
  );
  for (const item of approved.budget) {
    const pct = Math.round((item.amount / budgetTotal) * 100);
    addWrappedLine(`${item.category}: ${formatPdfInr(item.amount)} (${pct}%)`, {
      bold: true,
      size: 10,
    });
    if (item.note) {
      addWrappedLine(item.note, { size: 9, indent: 4, color: [87, 83, 78] });
    }
  }
  addWrappedLine(`Total Allocated: ${formatPdfInr(budgetTotal)}`, {
    bold: true,
    size: 10,
  });

  // 3. Checklist
  addSectionTitle('3. Execution Checklist');
  approved.checklist.forEach((item, idx) => {
    const box = checkedTasks[idx] ? '[x]' : '[ ]';
    addWrappedLine(`${box} ${item.task} — Owner: ${item.owner} (Due: ${item.due})`, {
      size: 10,
    });
  });

  // 4. Mistakes Caught & Fixed
  if (mistakes.length > 0) {
    addSectionTitle('4. Audit & Mistakes Log');
    for (const m of mistakes) {
      addWrappedLine(
        `[R${m.round} ${m.stepTitle}] (${m.status.toUpperCase()}) Problem: ${m.problem}`,
        { size: 9.5 }
      );
      addWrappedLine(`Fix: ${m.fix}`, {
        size: 9,
        indent: 4,
        color: [87, 83, 78],
      });
    }
  }

  return doc;
}

export function downloadEventPlanPdf(params: {
  input: EventInput;
  approved: Required<ApprovedOutputs>;
  mistakes: MistakeLogEntry[];
  health: HealthScoreState;
  engineMode: EngineMode;
  checkedTasks: Record<number, boolean>;
}): void {
  const doc = buildEventPlanPdf(params);
  const slug = params.input.eventType.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`${slug || 'event'}-plan.pdf`);
}
