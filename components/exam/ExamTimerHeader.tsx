import React, { memo, useEffect, useRef, useState } from 'react';
import { Clock, Globe, LayoutGrid, X } from 'lucide-react';
import { LANGUAGES } from '../../constants';
import { SelectMenu } from '../ui/SelectMenu';

export const formatClock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
};

interface CountdownProps {
  /** Epoch ms when time runs out. */
  deadline: number;
  onTimeUp: () => void;
}

/**
 * The only part of the exam that re-renders every second. Counts from a fixed
 * deadline, so it stays right after the app is backgrounded.
 */
export const Countdown = memo(({ deadline, onTimeUp }: CountdownProps) => {
  const [left, setLeft] = useState(() => Math.round((deadline - Date.now()) / 1000));
  const timeUp = useRef(onTimeUp);
  timeUp.current = onTimeUp;

  useEffect(() => {
    let fired = false;
    const tick = () => {
      const s = Math.round((deadline - Date.now()) / 1000);
      setLeft(s);
      if (s <= 0 && !fired) { fired = true; timeUp.current(); }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [deadline]);

  const tone = left <= 60 ? 'bg-rose-50 text-rose-700' : left <= 300 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-700';
  return (
    <span role="timer" aria-label="Time left" className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] font-semibold tabular-nums ${tone}`}>
      <Clock className="h-3.5 w-3.5" />
      {formatClock(left)}
    </span>
  );
});
Countdown.displayName = 'Countdown';

interface ExamTimerHeaderProps {
  title: string;
  category?: string;
  /** 0-based index of the question on screen. */
  index: number;
  /** Planned number of questions (some may still be loading). */
  total: number;
  deadline: number;
  onTimeUp: () => void;
  onExit: () => void;
  onOpenPalette: () => void;
  /** More questions are being written in the background. */
  loadingMore?: boolean;
  /** How far through the paper the student is, 0-1. */
  progress: number;
  /** Language the questions are shown in; with onLanguage, a compact switcher sits in the header. */
  language?: string;
  onLanguage?: (lang: string) => void;
}

const LANG_CODES: Record<string, string> = {
  English: 'EN', Hindi: 'HI', Bengali: 'BN', Telugu: 'TE', Marathi: 'MR', Tamil: 'TA', Gujarati: 'GU', Urdu: 'UR', Kannada: 'KN', Odia: 'OR',
  Punjabi: 'PA', Malayalam: 'ML', Spanish: 'ES', French: 'FR', German: 'DE', Chinese: 'ZH', Japanese: 'JA', Arabic: 'AR', Russian: 'RU',
};
/** Two-letter code for the header chip (ISO 639-1 where known). */
export const langCode = (lang: string) => LANG_CODES[lang] || lang.slice(0, 2).toUpperCase();
const LANGUAGE_OPTIONS = LANGUAGES.map(l => ({ value: l, label: l }));

/** Top bar: exit, title, subject badge, Q n/N, question language, timer and the question palette. */
export const ExamTimerHeader = memo(({ title, category, index, total, deadline, onTimeUp, onExit, onOpenPalette, loadingMore, progress, language, onLanguage }: ExamTimerHeaderProps) => (
  <header className="shrink-0 border-b border-slate-200 bg-white pt-[env(safe-area-inset-top)]">
    <div className="mx-auto flex max-w-3xl items-center gap-1.5 px-2 py-2 min-[360px]:gap-2 min-[360px]:px-3">
      <button type="button" onClick={onExit} aria-label="Exit exam" className="flex h-10 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 active:bg-slate-100 min-[360px]:w-10">
        <X className="h-5 w-5" />
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[15px] font-semibold leading-tight text-slate-900">{title}</h1>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-slate-500">
          <span className="shrink-0 font-semibold text-indigo-700">Q {index + 1}/{total}</span>
          {category && <span className="hidden truncate rounded-full bg-indigo-50 min-[400px]:inline px-2 py-0.5 text-[13px] font-medium text-indigo-700">{category}</span>}
        </div>
      </div>
      {onLanguage && (
        <SelectMenu compact label="Question language" value={language || 'English'} onChange={onLanguage} options={LANGUAGE_OPTIONS}
          className="h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[13px] font-bold tracking-wide text-slate-700 active:bg-slate-50"
          icon={<Globe className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />}
          display={<span aria-hidden="true">{langCode(language || 'English')}</span>} />
      )}
      <Countdown deadline={deadline} onTimeUp={onTimeUp} />
      <button type="button" onClick={onOpenPalette} aria-label="All questions" className="relative flex h-10 w-9 shrink-0 min-[360px]:w-10 items-center justify-center rounded-full text-slate-600 active:bg-slate-100">
        <LayoutGrid className="h-5 w-5" />
        {loadingMore && <span className="absolute right-2 top-2 h-2 w-2 animate-pulse rounded-full bg-indigo-500" aria-label="Loading more questions" />}
      </button>
    </div>
    <div className="h-0.5 w-full bg-slate-100">
      <div className="h-full bg-indigo-600 transition-[width] duration-200" style={{ width: `${Math.min(100, Math.max(0, progress * 100))}%` }} />
    </div>
  </header>
));
ExamTimerHeader.displayName = 'ExamTimerHeader';
