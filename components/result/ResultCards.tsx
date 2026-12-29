import React, { memo } from 'react';
import { ArrowLeft, BookOpen, Dumbbell, ListChecks, RotateCcw, Share2, Star, Trophy } from 'lucide-react';
import type { SyllabusData } from '../../types';

/*
 * Pre-built pieces of the result screen. Exam facts from the AI (marks,
 * negative marking, cutoff, rank analysis) arrive as plain text fields and
 * are only ever shown inside these cards.
 */

export const resultTier = (percentage: number) => {
  if (percentage >= 100) return { message: "Perfect Score! You're a Wizard!", Icon: Trophy, tone: 'bg-amber-100 text-amber-700' };
  if (percentage >= 80) return { message: 'Excellent Job! Almost there!', Icon: Star, tone: 'bg-emerald-100 text-emerald-700' };
  if (percentage >= 50) return { message: 'Good Effort! Keep practicing.', Icon: Dumbbell, tone: 'bg-indigo-100 text-indigo-700' };
  return { message: "Keep learning! You'll get better.", Icon: BookOpen, tone: 'bg-slate-200 text-slate-700' };
};

export const ResultHero = memo(({ percentage, topicName }: { percentage: number; topicName?: string }) => {
  const { message, Icon, tone } = resultTier(percentage);
  return (
    <header className="flex min-w-0 flex-col items-center gap-3 px-2 text-center">
      <span className={`flex h-20 w-20 items-center justify-center rounded-full ${tone}`} aria-hidden="true"><Icon className="h-10 w-10" /></span>
      <h1 className="font-display break-words text-[26px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-4xl">{message}</h1>
      <p className="break-words text-[15px] font-medium text-slate-500">
        You completed {topicName ? <span className="font-semibold text-slate-700">{topicName}</span> : 'the assessment'}.
      </p>
    </header>
  );
});

interface ScoreTilesProps {
  score: number;
  total: number;
  percentage: number;
  percentile: number | null;
  percentileLabel: string;
  /** Marks under the official scheme, when the exam has one. */
  marks?: { scored: number; max: number; correct: number; wrong: number };
}

const num = (n: number) => String(Math.round(n * 100) / 100);

const Tile = ({ value, label, tone }: { value: React.ReactNode; label: string; tone: string }) => (
  <div className={`min-w-0 rounded-2xl border px-2 py-3 text-center sm:p-5 ${tone}`}>
    <div className="break-words text-[24px] font-black leading-tight sm:text-4xl">{value}</div>
    <div className="mt-1 text-[13px] font-bold leading-tight opacity-80 [overflow-wrap:anywhere]">{label}</div>
  </div>
);

export const ScoreTiles = memo(({ score, total, percentage, percentile, percentileLabel, marks }: ScoreTilesProps) => (
  <section aria-label="Your score" className="min-w-0 space-y-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-8">
    <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 sm:gap-4">
      <Tile value={`${score}/${total}`} label="Score" tone="border-indigo-100 bg-indigo-50 text-indigo-700" />
      <Tile value={`${Math.round(percentage)}%`} label="Accuracy" tone="border-violet-100 bg-violet-50 text-violet-700" />
      <Tile
        value={percentile === null ? <span className="mx-auto block h-7 w-7 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-600" aria-label="Loading" /> : percentile.toFixed(1)}
        label={percentileLabel}
        tone="border-emerald-100 bg-emerald-50 text-emerald-700"
      />
    </div>
    {marks && (
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
        <span className="text-[14px] font-bold">Marks <span className="text-[18px] font-black tabular-nums">{num(marks.scored)}</span> / {num(marks.max)}</span>
        <span className="text-[13px] font-medium">+{num(marks.correct)} right{marks.wrong ? `, −${num(marks.wrong)} wrong` : ', no negative marking'}</span>
      </p>
    )}
    <div className="space-y-2">
      <div className="flex justify-between px-1 text-[13px] font-black uppercase tracking-widest text-slate-500">
        <span>Progress</span>
        <span>{Math.round(percentage)}%</span>
      </div>
      <div className="h-4 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percentage)}>
        <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-indigo-700 transition-all duration-1000" style={{ width: `${Math.max(0, Math.min(100, percentage))}%` }} />
      </div>
    </div>
  </section>
));

export const ExamInsights = memo(({ syllabus }: { syllabus: SyllabusData }) => {
  const rows: [string, string | undefined][] = [
    ['Total questions', syllabus.totalQuestions],
    ['Negative marking', syllabus.negativeMarking],
    ['Expected cutoff', syllabus.cutoff],
  ];
  return (
    <section aria-label="Exam insights" className="min-w-0 space-y-4 overflow-hidden rounded-3xl always-dark bg-gradient-to-br from-indigo-600 to-indigo-900 p-5 text-left text-white shadow-lg sm:p-8">
      <h3 className="border-b border-white/15 pb-3 text-[13px] font-black uppercase tracking-widest text-white/80">Exam insights</h3>
      <dl className="grid min-w-0 gap-4 sm:grid-cols-[repeat(3,minmax(0,1fr))] lg:grid-cols-1">
        {rows.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[13px] font-black uppercase tracking-wider text-white/70">{label}</dt>
            <dd className="mt-0.5 break-words text-[15px] font-bold leading-snug">{value || 'N/A'}</dd>
          </div>
        ))}
      </dl>
      {syllabus.rankAnalysis && (
        <div className="min-w-0">
          <p className="text-[13px] font-black uppercase tracking-wider text-white/70">Rank &amp; percentile analysis</p>
          <p className="mt-0.5 break-words text-[13.5px] leading-[1.55] text-white/90">{syllabus.rankAnalysis}</p>
        </div>
      )}
    </section>
  );
});

interface ResultActionsProps {
  onReview: () => void;
  onRestart: () => void;
  onShare: () => void;
  onGoHome: () => void;
}

export const ResultActions = memo(({ onReview, onRestart, onShare, onGoHome }: ResultActionsProps) => {
  const base = 'flex min-w-0 items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-center text-[15px] font-bold leading-tight transition-colors';
  return (
    <div className="grid min-w-0 grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 sm:flex sm:flex-wrap sm:justify-center sm:gap-3">
      <button type="button" onClick={onReview} className={`${base} col-span-2 bg-indigo-600 text-white shadow-lg active:bg-indigo-700 sm:px-8`}>
        <ListChecks className="h-5 w-5 shrink-0" aria-hidden="true" /> Review Questions
      </button>
      <button type="button" onClick={onRestart} className={`${base} border border-slate-200 bg-white text-slate-800 active:bg-slate-50 sm:px-8`}>
        <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" /> Try Again
      </button>
      <button type="button" onClick={onShare} className={`${base} border border-slate-200 bg-white text-slate-800 active:bg-slate-50 sm:px-8`}>
        <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" /> Share
      </button>
      <button type="button" onClick={onGoHome} className={`${base} col-span-2 text-slate-600 active:bg-slate-100 sm:px-8`}>
        <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" /> Back to Dashboard
      </button>
    </div>
  );
});
