import React, { memo, useEffect, useRef, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';

export type RecorderState = 'idle' | 'recording' | 'transcribing';

const BAR = '#C96442';

/** Live waveform: one bar every ~45 ms from the microphone level, scrolling left. */
export const LiveWaveform = memo(({ getLevel, active }: { getLevel: () => number; active: boolean }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g || !active) return;
    const bars: number[] = [];
    let raf = 0;
    let last = 0;
    const draw = (t: number) => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      if (t - last > 45) { bars.push(getLevel()); last = t; }
      const step = 5 * dpr;
      while (bars.length > Math.ceil(w / step)) bars.shift();
      g.clearRect(0, 0, w, h);
      g.fillStyle = BAR;
      bars.forEach((v, i) => {
        const bh = Math.max(2 * dpr, v * h * 0.92);
        g.fillRect(w - (bars.length - i) * step, (h - bh) / 2, 3 * dpr, bh);
      });
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [active, getLevel]);
  return <canvas ref={ref} className="h-9 min-w-0 flex-1" aria-hidden="true" />;
});
LiveWaveform.displayName = 'LiveWaveform';

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Shown above the answer box while recording or transcribing. */
export const RecorderPanel = memo(({ state, getLevel, startedAt, onDiscard }: {
  state: RecorderState; getLevel: () => number; startedAt: number; onDiscard: () => void;
}) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (state !== 'recording') return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [state]);
  if (state === 'idle') return null;
  if (state === 'transcribing') {
    return (
      <div role="status" className="flex min-w-0 items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[14px] font-medium text-slate-700">
        <Loader2 className="h-5 w-5 shrink-0 animate-spin text-indigo-600" />
        <span className="min-w-0">Transcribing and tidying your answer…</span>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/60 py-1.5 pl-3 pr-1.5" aria-label="Recording your answer">
      <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-rose-500" />
      <span className="w-11 shrink-0 font-mono text-[14px] font-semibold tabular-nums text-slate-800" aria-live="off">{clock(now - startedAt)}</span>
      <LiveWaveform getLevel={getLevel} active />
      <button type="button" onClick={onDiscard} aria-label="Discard the recording" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 active:bg-rose-100">
        <Trash2 className="h-[20px] w-[20px]" />
      </button>
    </div>
  );
});
RecorderPanel.displayName = 'RecorderPanel';

/** After a voice answer: says it was tidied, and lets the student see their exact words. */
export const CleanedNote = memo(({ via, original, onToggle }: { via: string; original: boolean; onToggle: () => void }) => (
  <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-[13px] text-slate-500">
    <span>{original ? 'Your exact words' : `Tidied from your recording (${via})`}</span>
    <button type="button" onClick={onToggle} className="font-semibold text-indigo-700 underline-offset-2 hover:underline">
      {original ? 'Use tidied version' : 'Show exact words'}
    </button>
  </p>
));
CleanedNote.displayName = 'CleanedNote';
