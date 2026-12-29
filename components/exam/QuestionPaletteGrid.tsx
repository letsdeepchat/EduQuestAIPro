import React, { memo } from 'react';
import { useOverlayBack } from '../../lib/useOverlayBack';
import { X } from 'lucide-react';
import { PaperSection } from './paperLayout';

export type PaletteStatus = 'current' | 'answered' | 'marked' | 'answered-marked' | 'visited' | 'new';

export const paletteStatus = (isCurrent: boolean, answered: boolean, marked: boolean, visited: boolean): PaletteStatus => {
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
  sections: PaperSection[];
  answers: Record<string, number>;
  marked: Record<string, true>;
  visited: Record<string, true>;
  currentId: string | null;
  /** Sections still being written; their empty slots pulse. */
  loadingBySection: Record<string, boolean>;
  total: number;
  onJump: (id: string) => void;
  onSubmit: () => void;
}

/** Centred panel with every question number, grouped by section. */
export const QuestionPaletteGrid = memo(({ open, onClose, sections, answers, marked, visited, currentId, loadingBySection, total, onJump, onSubmit }: QuestionPaletteGridProps) => {
  useOverlayBack(open, onClose, true);
  if (!open) return null;
  const answeredCount = sections.reduce((n, s) => n + s.questions.filter(q => answers[q.id] !== undefined).length, 0);

  return (
    <div className="fixed inset-0 z-50 box-border w-full max-w-[100vw] overflow-x-hidden flex items-center justify-center px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]" role="dialog" aria-modal="true" aria-label="All questions">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-slate-900/40" />
      <div className="menu-in relative box-border flex max-h-[80vh] w-full min-w-0 max-w-3xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl">
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">All questions</h2>
            <p className="text-[13px] text-slate-500">{answeredCount} of {total} answered</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 active:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 px-5 pb-3">
          {LEGEND.map(([s, label]) => (
            <span key={s} className="flex items-center gap-1.5 text-[13px] text-slate-600">
              <span className={`h-3.5 w-3.5 rounded ${CELL[s]}`} />{label}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-4">
          {sections.map(s => {
            const empty = Math.max(0, s.planned - s.questions.length);
            return (
              <div key={s.name || 'paper'} className="mb-4">
                {s.name && <p className="mb-2 text-[13px] font-bold uppercase tracking-wide text-slate-500">{s.name}</p>}
                <div className="grid grid-cols-6 gap-2 sm:grid-cols-10">
                  {s.questions.map((q, i) => {
                    const st = paletteStatus(q.id === currentId, answers[q.id] !== undefined, !!marked[q.id], !!visited[q.id]);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => onJump(q.id)}
                        aria-label={`Question ${s.offset + i + 1}`}
                        aria-current={q.id === currentId ? 'true' : undefined}
                        className={`flex aspect-square items-center justify-center rounded-lg text-[13px] font-semibold ${CELL[st]}`}
                      >
                        {s.offset + i + 1}
                      </button>
                    );
                  })}
                  {Array.from({ length: Math.min(empty, 60) }, (_, k) => (
                    <span
                      key={`e${k}`}
                      aria-label={`Question ${s.offset + s.questions.length + k + 1} ${loadingBySection[s.name] ? 'loading' : 'not available'}`}
                      className={`flex aspect-square items-center justify-center rounded-lg border border-dashed border-slate-200 text-[13px] text-slate-300 ${loadingBySection[s.name] ? 'animate-pulse' : ''}`}
                    >
                      {s.offset + s.questions.length + k + 1}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="border-t border-slate-100 px-5 py-3">
          <button type="button" onClick={onSubmit} className="h-12 w-full rounded-lg bg-slate-900 text-[15px] font-semibold text-white active:bg-slate-800">
            Submit exam
          </button>
        </div>
      </div>
    </div>
  );
});
QuestionPaletteGrid.displayName = 'QuestionPaletteGrid';
