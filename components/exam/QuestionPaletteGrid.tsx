import React, { memo, useMemo } from 'react';
import { X } from 'lucide-react';
import { Question } from '../../types';

export type PaletteStatus = 'current' | 'answered' | 'marked' | 'answered-marked' | 'visited' | 'new';

export const paletteStatus = (id: string, isCurrent: boolean, answered: boolean, marked: boolean, visited: boolean): PaletteStatus => {
  if (isCurrent) return 'current';
  if (marked) return answered ? 'answered-marked' : 'marked';
  if (answered) return 'answered';
  return visited ? 'visited' : 'new';
};

const CELL: Record<PaletteStatus, string> = {
  current: 'bg-indigo-600 text-white ring-2 ring-indigo-300',
  answered: 'bg-emerald-500 text-white',
  marked: 'bg-violet-500 text-white',
  'answered-marked': 'bg-violet-500 text-white ring-2 ring-emerald-400',
  visited: 'bg-rose-50 text-rose-700 border border-rose-200',
  new: 'bg-white text-slate-600 border border-slate-200',
};

const LEGEND: [PaletteStatus, string][] = [
  ['answered', 'Answered'],
  ['visited', 'Not answered'],
  ['marked', 'Marked'],
  ['new', 'Not visited'],
];

interface QuestionPaletteGridProps {
  open: boolean;
  onClose: () => void;
  questions: Question[];
  answers: Record<string, number>;
  marked: Record<string, true>;
  visited: Record<string, true>;
  currentIndex: number;
  /** Planned total; slots not written yet are shown greyed out. */
  total: number;
  onJump: (index: number) => void;
  onSubmit: () => void;
}

/** Bottom sheet with every question number, grouped by section. */
export const QuestionPaletteGrid = memo(({ open, onClose, questions, answers, marked, visited, currentIndex, total, onJump, onSubmit }: QuestionPaletteGridProps) => {
  const groups = useMemo(() => {
    const out: { name: string; items: number[] }[] = [];
    questions.forEach((q, i) => {
      const name = q.section || '';
      const last = out[out.length - 1];
      if (last && last.name === name) last.items.push(i);
      else out.push({ name, items: [i] });
    });
    return out;
  }, [questions]);

  if (!open) return null;
  const pending = Math.max(0, total - questions.length);
  const answeredCount = questions.filter(q => answers[q.id] !== undefined).length;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label="All questions">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-slate-900/40" />
      <div className="relative flex max-h-[80vh] w-full max-w-3xl flex-col rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl">
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">All questions</h2>
            <p className="text-[12px] text-slate-500">{answeredCount} of {total} answered</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 active:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 px-5 pb-3">
          {LEGEND.map(([s, label]) => (
            <span key={s} className="flex items-center gap-1.5 text-[11px] text-slate-600">
              <span className={`h-3.5 w-3.5 rounded ${CELL[s]}`} />{label}
            </span>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-4">
          {groups.map((g, gi) => (
            <div key={`${g.name}-${gi}`} className="mb-4">
              {g.name && <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">{g.name}</p>}
              <div className="grid grid-cols-6 gap-2 sm:grid-cols-10">
                {g.items.map(i => {
                  const q = questions[i];
                  const st = paletteStatus(q.id, i === currentIndex, answers[q.id] !== undefined, !!marked[q.id], !!visited[q.id]);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onJump(i)}
                      aria-label={`Question ${i + 1}`}
                      aria-current={i === currentIndex ? 'true' : undefined}
                      className={`flex aspect-square items-center justify-center rounded-xl text-[13px] font-semibold ${CELL[st]}`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {pending > 0 && (
            <div className="grid grid-cols-6 gap-2 sm:grid-cols-10" aria-label={`${pending} questions still loading`}>
              {Array.from({ length: Math.min(pending, 60) }, (_, k) => (
                <span key={k} className="flex aspect-square animate-pulse items-center justify-center rounded-xl border border-dashed border-slate-200 text-[12px] text-slate-300">
                  {questions.length + k + 1}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="border-t border-slate-100 px-5 py-3">
          <button type="button" onClick={onSubmit} className="h-12 w-full rounded-2xl bg-slate-900 text-[15px] font-semibold text-white active:bg-slate-800">
            Submit exam
          </button>
        </div>
      </div>
    </div>
  );
});
QuestionPaletteGrid.displayName = 'QuestionPaletteGrid';
