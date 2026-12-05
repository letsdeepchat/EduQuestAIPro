import React, { memo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Question, UserPreferences } from '../../types';
import { MathText } from './mathText';
import { OptionList } from './OptionList';
import { DiagramAssetSlot } from './DiagramAssetSlot';
import { ReasoningExplanationDrawer } from './ReasoningExplanationDrawer';

export type QuestionCardMode = 'exam' | 'practice' | 'review';

interface QuestionCardProps {
  question: Question;
  /** 1-based number shown beside the question. */
  number?: number;
  mode: QuestionCardMode;
  selected: number | null | undefined;
  onSelect?: (index: number) => void;
  /** For drawing a figure on demand. */
  prefs?: UserPreferences;
  /** Per-question countdown, shown after the difficulty pill. */
  timer?: React.ReactNode;
}

const KIND_LABEL: Record<string, string> = {
  numerical: 'Numerical',
  assertion_reason: 'Assertion & Reason',
  passage: 'Passage based',
  stepwise: 'Step-by-step',
};

const DIFFICULTY: Record<string, string> = {
  easy: 'text-emerald-700 bg-emerald-50',
  medium: 'text-amber-700 bg-amber-50',
  hard: 'text-rose-700 bg-rose-50',
};

/** Comprehension text: collapsible so long passages don't push the question off screen. */
const PassageBlock = memo(({ text }: { text: string }) => {
  const [open, setOpen] = useState(true);
  return (
    <section className="rounded-2xl border border-slate-200 bg-slate-50">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex w-full items-center justify-between px-4 py-2.5 text-left">
        <span className="text-[13px] font-bold uppercase tracking-wide text-slate-500">Read the passage</span>
        <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="max-h-[38vh] overflow-y-auto px-4 pb-4">
          <MathText as="p" text={text} className="text-[14.5px] leading-7 text-slate-700" />
        </div>
      )}
    </section>
  );
});
PassageBlock.displayName = 'PassageBlock';

const AssertionReasonBlock = memo(({ assertion, reason }: { assertion: string; reason: string }) => (
  <div className="space-y-2">
    {([['Assertion (A)', assertion], ['Reason (R)', reason]] as const).map(([label, text]) => (
      <div key={label} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
        <p className="mb-1 text-[13px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
        <MathText as="p" text={text} className="text-[15px] leading-relaxed text-slate-800" />
      </div>
    ))}
  </div>
));
AssertionReasonBlock.displayName = 'AssertionReasonBlock';

/**
 * One question, whatever its type: passage, assertion-reason, numerical,
 * step-by-step or plain MCQ. The AI only supplies the data; layout is fixed.
 */
export const QuestionCard = memo(({ question, number, mode, selected, onSelect, prefs, timer }: QuestionCardProps) => {
  const answered = selected !== null && selected !== undefined;
  const reveal = mode === 'review' || (mode === 'practice' && answered);
  const locked = mode === 'review' || (mode === 'practice' && answered);
  const kindLabel = question.kind ? KIND_LABEL[question.kind] : undefined;
  const difficulty = (question.difficulty || '').toLowerCase();
  const stem = question.text || question.question || '';

  return (
    <article className="space-y-4" aria-labelledby={`q-${question.id}`}>
      {(kindLabel || question.difficulty || question.revision || timer) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {question.revision && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[13px] font-semibold text-amber-800" title="From your past mistakes">Revision</span>}
          {kindLabel && <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[13px] font-semibold text-indigo-700">{kindLabel}</span>}
          {question.difficulty && (
            <span className={`rounded-full px-2.5 py-1 text-[13px] font-semibold ${DIFFICULTY[difficulty] || 'bg-slate-100 text-slate-600'}`}>{question.difficulty}</span>
          )}
          {timer}
        </div>
      )}

      {question.passage && <PassageBlock text={question.passage} />}
      {question.assertion && question.reason && <AssertionReasonBlock assertion={question.assertion} reason={question.reason} />}

      <h2 id={`q-${question.id}`} className="flex gap-2 text-[17px] font-semibold leading-relaxed text-slate-900">
        {number !== undefined && <span className="shrink-0 text-slate-400">{number}.</span>}
        <MathText text={stem} className="min-w-0 flex-1" />
      </h2>

      {(question.imageUrl || question.diagramPrompt) && (
        <DiagramAssetSlot imageUrl={question.imageUrl} diagramPrompt={question.diagramPrompt} prefs={prefs} />
      )}

      <OptionList
        options={question.options}
        selected={selected}
        correct={question.correctAnswer}
        reveal={reveal}
        locked={locked}
        numeric={question.kind === 'numerical'}
        onSelect={onSelect}
      />

      {reveal && <ReasoningExplanationDrawer question={question} defaultOpen />}
    </article>
  );
});
QuestionCard.displayName = 'QuestionCard';
