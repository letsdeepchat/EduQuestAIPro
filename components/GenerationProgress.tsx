import React, { memo, useEffect, useState } from 'react';
import { Check, Lightbulb } from 'lucide-react';

/** Seconds since the component mounted, updated once a second. */
export const useElapsed = () => {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const id = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);
  return seconds;
};

interface GenerationProgressProps {
  heading: string;
  /** Four stage labels, in order. */
  stages: string[];
  /** Index of the stage in progress; earlier stages show as done. */
  active: number;
  /** Short briefing cards, rotated every few seconds. */
  tips: string[];
  seconds: number;
  /** Rough share of the work done (0-1), for the bar. */
  progress: number;
}

const TIP_MS = 4500;

/**
 * Progress shown while the AI works in the background: a four-stage tracker
 * and rotating briefing cards, so the wait feels informative rather than idle.
 */
export const GenerationProgress = memo(({ heading, stages, active, tips, seconds, progress }: GenerationProgressProps) => {
  const [tip, setTip] = useState(0);
  useEffect(() => {
    if (tips.length < 2) return;
    const id = window.setInterval(() => setTip(t => (t + 1) % tips.length), TIP_MS);
    return () => window.clearInterval(id);
  }, [tips.length]);
  const pct = Math.round(Math.min(0.96, Math.max(0.04, progress)) * 100);

  return (
    <section className="rounded-3xl border border-[#E5E2DC] bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(31,30,29,0.04)]" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-[16px] font-bold leading-tight text-[#1F1E1D]" role="status">{heading}</h2>
        <span className="shrink-0 rounded-full bg-[#F4F3EE] px-2.5 py-1 text-[13px] font-semibold tabular-nums text-[#5C5A55]">{seconds}s</span>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#F4F3EE]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progress">
        <div className="h-full rounded-full bg-[#D97757] transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
      </div>

      <ol className="mt-4 space-y-2.5">
        {stages.map((label, i) => {
          const state = i < active ? 'done' : i === active ? 'active' : 'todo';
          return (
            <li key={label} className="flex items-center gap-3" aria-current={state === 'active' ? 'step' : undefined}>
              <span
                className={
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold ' +
                  (state === 'done' ? 'bg-[#2E7D5B] text-white' : state === 'active' ? 'border-2 border-[#D97757] text-[#C96442]' : 'border border-[#D4D0C8] text-[#9C978E]')
                }
              >
                {state === 'done' ? <Check className="h-4 w-4" strokeWidth={3} /> : state === 'active'
                  ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#F0C7B3] border-t-[#C96442]" />
                  : i + 1}
              </span>
              <span className={'text-[14px] leading-snug ' + (state === 'todo' ? 'text-[#9C978E]' : state === 'active' ? 'font-semibold text-[#1F1E1D]' : 'text-[#5C5A55]')}>
                {label}
              </span>
            </li>
          );
        })}
      </ol>

      {tips.length > 0 && (
        <div className="mt-4 rounded-2xl border border-[#F0C7B3] bg-[#FCF3EE] p-3.5">
          <div key={tip} className="tip-in flex gap-2.5">
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-[#C96442]" />
            <p className="text-[14px] leading-snug text-[#45433F]">{tips[tip % tips.length]}</p>
          </div>
          {tips.length > 1 && (
            <div className="mt-2.5 flex justify-center gap-1.5" aria-hidden="true">
              {tips.map((_, i) => (
                <span key={i} className={'h-1.5 rounded-full transition-all ' + (i === tip % tips.length ? 'w-4 bg-[#D97757]' : 'w-1.5 bg-[#E5E2DC]')} />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
});
GenerationProgress.displayName = 'GenerationProgress';

/** Stage index from elapsed seconds and the times each stage starts. */
export const stageAt = (seconds: number, starts: number[]) => {
  let i = 0;
  starts.forEach((s, k) => { if (seconds >= s) i = k; });
  return i;
};

/** Bar position that keeps creeping forward but never claims to be done. */
export const creep = (seconds: number, expected: number) => 1 - Math.exp(-seconds / expected);
