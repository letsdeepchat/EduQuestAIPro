import React from 'react';
import { useOverlayBack } from '../../lib/useOverlayBack';
import { FileCheck2, Sparkles, X } from 'lucide-react';
import type { CachedPaper } from '../../services/paperCache';

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
};

/**
 * Before a mock test or practice set: a paper for the same exam is already
 * saved on this device. Opening it costs no AI calls; only "Generate new paper"
 * writes a new one.
 */
export const PaperChoiceSheet: React.FC<{
  choice: { paper: CachedPaper; retake?: boolean } | null;
  onSaved: () => void;
  onNew: () => void;
  onClose: () => void;
}> = ({ choice, onSaved, onNew, onClose }) => {
  useOverlayBack(!!choice, onClose, true);
  if (!choice) return null;
  const { paper, retake } = choice;
  const total = paper.sections.reduce((a, s) => a + s.planned, 0);
  const answered = paper.progress ? Object.keys(paper.progress.answers || {}).length : 0;
  const inProgress = !retake && !!paper.progress && answered > 0;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Saved paper">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#1F1E1D]/40" />
      <div className="menu-in relative w-full max-w-md rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 rounded-full p-2 text-[#75716A] hover:bg-[#F4F3EE]"><X className="h-5 w-5" /></button>
        <h2 className="pr-8 text-[17px] font-extrabold text-[#1F1E1D]">{retake ? 'Try again' : inProgress ? 'Carry on where you left off?' : 'You have a saved paper'}</h2>
        <p className="mt-1 text-[13.5px] text-[#75716A]">
          {paper.title} · {paper.questions.length}{paper.complete ? '' : ` of ${total}`} questions · made {ago(paper.createdAt)}
          {inProgress ? ` · ${answered} answered` : paper.attempts ? ` · attempted ${paper.attempts}×` : ''}
        </p>
        <div className="mt-4 grid gap-2">
          <button type="button" onClick={onSaved} data-testid="open-saved-paper"
            className="flex items-center gap-3 rounded-2xl bg-[#C96442] p-3.5 text-left text-white active:bg-[#B4512F]">
            <FileCheck2 className="h-6 w-6 shrink-0" />
            <span className="min-w-0">
              <span className="block text-[15px] font-bold">{retake ? 'Retake the same paper' : inProgress ? 'Resume saved paper' : 'Open saved paper'}</span>
              <span className="block text-[12.5px] text-white/85">Opens instantly from this device, no AI needed{paper.complete ? '' : '; the missing questions are written while you start'}</span>
            </span>
          </button>
          <button type="button" onClick={onNew} data-testid="generate-new-paper"
            className="flex items-center gap-3 rounded-2xl border border-[#E5E2DC] p-3.5 text-left active:bg-[#FAF9F6]">
            <Sparkles className="h-6 w-6 shrink-0 text-[#C96442]" />
            <span className="min-w-0">
              <span className="block text-[15px] font-bold text-[#1F1E1D]">Generate new paper</span>
              <span className="block text-[12.5px] text-[#75716A]">Fresh questions written by the AI</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
