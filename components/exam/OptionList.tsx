import React, { memo, useCallback } from 'react';
import { Check, X } from 'lucide-react';
import { MathText } from './mathText';

export type OptionState = 'idle' | 'selected' | 'correct' | 'wrong' | 'dimmed';

interface OptionListProps {
  options: string[];
  /** Index the student picked, or null. */
  selected: number | null | undefined;
  /** Index of the right answer; only used when `reveal` is true. */
  correct?: number;
  /** Show right/wrong colours (practice after answering, and review). */
  reveal?: boolean;
  /** No more changes (practice after answering, review). */
  locked?: boolean;
  /** Numerical answers read better in a fixed-width font. */
  numeric?: boolean;
  onSelect?: (index: number) => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const optionState = (idx: number, selected: number | null | undefined, correct: number | undefined, reveal: boolean): OptionState => {
  if (!reveal) return selected === idx ? 'selected' : 'idle';
  if (idx === correct) return 'correct';
  if (idx === selected) return 'wrong';
  return 'dimmed';
};

const ROW: Record<OptionState, string> = {
  idle: 'border-slate-200 bg-white text-slate-800 active:bg-slate-50',
  selected: 'border-indigo-600 bg-indigo-50 text-indigo-950 ring-1 ring-indigo-600',
  correct: 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-600',
  wrong: 'border-rose-500 bg-rose-50 text-rose-950',
  dimmed: 'border-slate-200 bg-white text-slate-500',
};

const BADGE: Record<OptionState, string> = {
  idle: 'bg-slate-100 text-slate-600',
  selected: 'bg-indigo-600 text-white',
  correct: 'bg-emerald-600 text-white',
  wrong: 'bg-rose-500 text-white',
  dimmed: 'bg-slate-100 text-slate-400',
};

interface OptionRowProps {
  idx: number;
  text: string;
  state: OptionState;
  checked: boolean;
  locked: boolean;
  numeric: boolean;
  onPick: (idx: number) => void;
}

const OptionRow = memo(({ idx, text, state, checked, locked, numeric, onPick }: OptionRowProps) => (
  <button
    type="button"
    role="radio"
    aria-checked={checked}
    aria-label={`Option ${LETTERS[idx]}`}
    disabled={locked}
    onClick={() => onPick(idx)}
    className={`w-full min-h-[52px] flex items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors duration-100 disabled:cursor-default ${ROW[state]}`}
  >
    <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold ${BADGE[state]}`}>
      {state === 'correct' ? <Check className="h-4 w-4" strokeWidth={3} /> : state === 'wrong' ? <X className="h-4 w-4" strokeWidth={3} /> : LETTERS[idx]}
    </span>
    <span className="min-w-0 flex-1 pt-0.5">
      <MathText text={text} className={`text-[15px] leading-relaxed ${numeric ? 'font-mono tabular-nums' : ''}`} />
      {state === 'correct' && <span className="mt-1 block text-[13px] font-semibold text-emerald-700">Correct answer</span>}
      {state === 'wrong' && <span className="mt-1 block text-[13px] font-semibold text-rose-600">Your answer</span>}
    </span>
  </button>
));
OptionRow.displayName = 'OptionRow';

/** The four answer choices as large, touch-friendly rows. */
export const OptionList = memo(({ options, selected, correct, reveal = false, locked = false, numeric = false, onSelect }: OptionListProps) => {
  const onPick = useCallback((idx: number) => { if (!locked) onSelect?.(idx); }, [locked, onSelect]);
  return (
    <div role="radiogroup" aria-label="Answer options" className="flex flex-col gap-2.5">
      {options.map((text, idx) => (
        <OptionRow
          key={idx}
          idx={idx}
          text={text}
          state={optionState(idx, selected, correct, reveal)}
          checked={selected === idx}
          locked={locked || !onSelect}
          numeric={numeric}
          onPick={onPick}
        />
      ))}
    </div>
  );
});
OptionList.displayName = 'OptionList';
