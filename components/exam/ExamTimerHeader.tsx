import React, { memo, useEffect, useRef, useState } from 'react';
import { Clock, LayoutGrid, X } from 'lucide-react';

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
}

/** Top bar: exit, title, subject badge, Q n/N, timer and the question palette. */
export const ExamTimerHeader = memo(({ title, category, index, total, deadline, onTimeUp, onExit, onOpenPalette, loadingMore, progress }: ExamTimerHeaderProps) => (
  <header className="shrink-0 border-b border-slate-200 bg-white pt-[env(safe-area-inset-top)]">
    <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 py-2">
      <button type="button" onClick={onExit} aria-label="Exit exam" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 active:bg-slate-100">
        <X className="h-5 w-5" />
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[15px] font-semibold leading-tight text-slate-900">{title}</h1>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-slate-500">
          <span className="shrink-0 font-semibold text-indigo-700">Q {index + 1}/{total}</span>
          {category && <span className="truncate rounded-full bg-indigo-50 px-2 py-0.5 text-[13px] font-medium text-indigo-700">{category}</span>}
        </div>
      </div>
      <Countdown deadline={deadline} onTimeUp={onTimeUp} />
      <button type="button" onClick={onOpenPalette} aria-label="All questions" className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-600 active:bg-slate-100">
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
