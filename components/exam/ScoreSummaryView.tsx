import React, { memo } from 'react';
import { useOverlayBack } from '../../lib/useOverlayBack';

export interface ExamTally {
  total: number;
  loaded: number;
  answered: number;
  marked: number;
  /** Practice mode only: answers checked so far. */
  correct?: number;
}

interface ScoreSummaryViewProps {
  open: boolean;
  tally: ExamTally;
  /** Practice shows the running score; exams keep it hidden until submit. */
  showScore: boolean;
  /** Questions still being written in the background. */
  loadingMore: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Submit check: what's answered, skipped and marked before the paper is handed in. */
export const ScoreSummaryView = memo(({ open, tally, showScore, loadingMore, onCancel, onConfirm }: ScoreSummaryViewProps) => {
  useOverlayBack(open, onCancel, true);
  if (!open) return null;
  const unanswered = tally.loaded - tally.answered;
  const notLoaded = Math.max(0, tally.total - tally.loaded);
  const rows: [string, number, string][] = [
    ['Answered', tally.answered, 'text-emerald-700'],
    ['Not answered', unanswered, 'text-rose-600'],
    ['Marked for review', tally.marked, 'text-violet-700'],
  ];
  if (notLoaded > 0) rows.push([loadingMore ? 'Still loading' : 'Not loaded', notLoaded, 'text-slate-500']);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]" role="dialog" aria-modal="true" aria-label="Submit exam">
      <button type="button" aria-label="Close" onClick={onCancel} className="absolute inset-0 bg-slate-900/40" />
      <div className="menu-in relative max-h-full w-full max-w-md overflow-y-auto rounded-lg bg-white p-5 shadow-2xl">
        <h2 className="text-lg font-semibold text-slate-900">Submit exam?</h2>
        <p className="mt-1 text-[13px] text-slate-500">You can't change answers after submitting.</p>

        {showScore && tally.correct !== undefined && (
          <div className="mt-4 rounded-lg bg-indigo-50 px-4 py-3">
            <p className="text-[13px] font-medium text-indigo-700">Score so far</p>
            <p className="text-2xl font-bold tabular-nums text-indigo-950">{tally.correct}<span className="text-base font-medium text-indigo-700"> / {tally.answered} answered</span></p>
          </div>
        )}

        <dl className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {rows.map(([label, value, tone]) => (
            <div key={label} className="flex items-center justify-between px-4 py-3">
              <dt className="text-[14px] text-slate-600">{label}</dt>
              <dd className={`text-[15px] font-semibold tabular-nums ${tone}`}>{value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={onCancel} className="h-12 rounded-lg border border-slate-200 text-[15px] font-semibold text-slate-700 active:bg-slate-50">
            Keep going
          </button>
          <button type="button" onClick={onConfirm} className="h-12 rounded-lg bg-indigo-600 text-[15px] font-semibold text-white active:bg-indigo-700">
            Submit
          </button>
        </div>
      </div>
    </div>
  );
});
ScoreSummaryView.displayName = 'ScoreSummaryView';
