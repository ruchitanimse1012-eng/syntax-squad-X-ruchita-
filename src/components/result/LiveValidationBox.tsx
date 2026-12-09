import { memo } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { ReviewIssue } from '../../engine/types';

interface LiveValidationBoxProps {
  issues: ReviewIssue[];
}

/** Displays live code-check errors for inline edits with an aria-live alert. */
export const LiveValidationBox = memo(function LiveValidationBox({
  issues,
}: LiveValidationBoxProps) {
  if (issues.length === 0) return null;

  return (
    <div
      role="alert"
      aria-live="polite"
      className="mb-4 rounded-xl border border-orange-300 bg-orange-50 p-3.5 text-sm text-orange-950"
    >
      <div className="flex items-center gap-2 font-bold text-orange-800">
        <AlertTriangle
          className="h-4 w-4 shrink-0 text-orange-600"
          aria-hidden="true"
        />
        <span>Live validation check failed ({issues.length})</span>
      </div>
      <ul className="mt-2 space-y-1.5 text-xs text-stone-800">
        {issues.map((issue, idx) => (
          <li key={idx}>
            <strong>Problem:</strong> {issue.problem}{' '}
            <span className="text-orange-800">({issue.fix})</span>
          </li>
        ))}
      </ul>
    </div>
  );
});
