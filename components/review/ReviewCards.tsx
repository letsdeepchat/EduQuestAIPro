import React, { forwardRef, memo } from 'react';
import {
  AlertCircle, ArrowLeft, BookOpen, CheckCircle2, ChevronLeft, ChevronRight, Clock, Download, FastForward,
  HelpCircle, Layers, List, Minus, Sparkles, TrendingDown, TrendingUp, Trophy, XCircle,
} from 'lucide-react';
import type { Question } from '../../types';
import { QuestionCard } from '../exam/QuestionCard';
import { AttemptTrend, ReviewFilter, ReviewStats, ReviewStatus, ReviewViewMode, formatDuration, statusOf } from './reviewModel';

/*
 * Pre-built pieces of the Review & Solutions screen. They take plain data and
 * never size themselves from their content: every row wraps or shrinks inside
 * the phone width (checked at 320 to 412 px).
 */

const STATUS_BADGE: Record<ReviewStatus, { label: string; className: string; Icon: typeof CheckCircle2 }> = {
  correct: { label: 'Correct (+1)', className: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle2 },
  incorrect: { label: 'Incorrect (0)', className: 'bg-rose-50 text-rose-700 border-rose-200', Icon: XCircle },
  unanswered: { label: 'Unanswered', className: 'bg-slate-100 text-slate-700 border-slate-200', Icon: HelpCircle },
};

export const ReviewStatusBadge = memo(({ status, compact = false }: { status: ReviewStatus; compact?: boolean }) => {
  const { label, className, Icon } = STATUS_BADGE[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-[12px] font-bold uppercase tracking-wide ${className}`}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      {compact ? label.replace(/ \(.*\)$/, '') : label}
    </span>
  );
});

interface ReviewHeaderProps {
  examType?: string;
  topicName?: string;
  viewMode: ReviewViewMode;
  onViewMode: (mode: ReviewViewMode) => void;
  onBack: () => void;
  onDownload: () => void;
  exporting: boolean;
}

export const ReviewHeader = memo(({ examType, topicName, viewMode, onViewMode, onBack, onDownload, exporting }: ReviewHeaderProps) => {
  const mode = (value: ReviewViewMode, label: string, Icon: typeof Layers) => (
    <button
      type="button"
      onClick={() => onViewMode(value)}
      aria-pressed={viewMode === value}
      className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-center text-[13px] font-bold leading-tight transition-colors ${
        viewMode === value ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 active:bg-white/60'
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );

  return (
    <header className="min-w-0 space-y-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-4 sm:space-y-0 sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <button type="button" onClick={onBack} aria-label="Back to dashboard" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-600 active:bg-slate-100">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="font-display text-[22px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-2xl">Review &amp; Solutions</h1>
            <span className="whitespace-nowrap rounded-lg border border-indigo-100 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-indigo-700">Detailed analysis</span>
          </div>
          <p className="mt-1 break-words text-[13px] font-medium text-slate-500">
            {examType || 'Exam paper'}{topicName && topicName !== examType ? ` · ${topicName}` : ''}
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-stretch gap-2">
        <div role="group" aria-label="View" className="flex min-w-0 grow basis-[15rem] items-stretch rounded-2xl border border-slate-200 bg-slate-100 p-1 sm:grow-0 sm:basis-auto">
          {mode('stepped', 'Step-by-Step', Layers)}
          {mode('list', 'All Questions', List)}
        </div>
        <button
          type="button"
          onClick={onDownload}
          disabled={exporting}
          className="flex grow basis-[8rem] items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-indigo-600 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow-sm active:bg-indigo-700 disabled:bg-slate-100 disabled:text-slate-400 sm:grow-0 sm:basis-auto"
        >
          {exporting
            ? <><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-500" aria-hidden="true" />Exporting…</>
            : <><Download className="h-4 w-4" aria-hidden="true" />PDF Report</>}
        </button>
      </div>
    </header>
  );
});

interface ReviewSummaryProps {
  accuracy: number;
  score: number;
  total: number;
  stats: ReviewStats;
  timeSpentSeconds: number;
  trend: AttemptTrend;
  previousBest?: number;
  onNextMistake: () => void;
}

const Metric = ({ label, icon, children, note }: { label: string; icon: React.ReactNode; children: React.ReactNode; note?: React.ReactNode }) => (
  <div className="min-w-0 space-y-2 rounded-2xl border border-white/15 bg-white/10 p-3 sm:p-4">
    <div className="flex min-w-0 items-center justify-between gap-2 text-white/75">
      <span className="min-w-0 text-[10px] font-black uppercase leading-tight tracking-wider sm:tracking-widest">{label}</span>
      <span className="shrink-0" aria-hidden="true">{icon}</span>
    </div>
    {children}
    {note && <p className="break-words text-[11.5px] font-medium leading-snug text-white/75">{note}</p>}
  </div>
);

export const ReviewSummary = memo(({ accuracy, score, total, stats, timeSpentSeconds, trend, previousBest, onNextMistake }: ReviewSummaryProps) => {
  const avg = timeSpentSeconds > 0 && total > 0 ? Math.round(timeSpentSeconds / total) : null;
  const TrendIcon = trend.type === 'improved' ? TrendingUp : trend.type === 'declined' ? TrendingDown : Minus;
  return (
    <section aria-label="Session summary" className="relative min-w-0 overflow-hidden rounded-[2rem] bg-gradient-to-br from-indigo-600 to-indigo-900 p-4 text-white shadow-lg sm:p-6 md:p-8">
      <div className="relative min-w-0 space-y-5">
        <div className="min-w-0 space-y-3 border-b border-white/15 pb-4 md:flex md:items-center md:justify-between md:gap-4 md:space-y-0">
          <div className="min-w-0">
            <span className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-white/80">
              <Sparkles className="h-3 w-3" aria-hidden="true" /> Session summary report
            </span>
            <h2 className="font-display break-words text-[22px] font-extrabold leading-tight tracking-tight sm:text-2xl md:text-3xl">Comprehensive Performance Breakdown</h2>
          </div>
          {stats.incorrect > 0 && (
            <button type="button" onClick={onNextMistake} className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/15 px-3.5 py-2.5 text-[13px] font-bold text-white active:bg-white/25">
              <FastForward className="h-4 w-4" aria-hidden="true" />
              Review {stats.incorrect} {stats.incorrect === 1 ? 'mistake' : 'mistakes'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 sm:gap-3 lg:grid-cols-[repeat(4,minmax(0,1fr))]">
          <Metric label="Accuracy" icon={<Trophy className="h-4 w-4 text-amber-300" />}>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[28px] font-black leading-none sm:text-3xl">{accuracy}%</span>
              <span className="text-xs font-bold text-white/75">({score}/{total})</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <div className={`h-full rounded-full ${accuracy >= 80 ? 'bg-emerald-300' : accuracy >= 50 ? 'bg-amber-300' : 'bg-rose-300'}`} style={{ width: `${Math.min(100, accuracy)}%` }} />
            </div>
          </Metric>

          <Metric label="Responses" icon={<BookOpen className="h-4 w-4" />} note={stats.correct === total ? 'All answered correctly!' : `${stats.incorrect} need${stats.incorrect === 1 ? 's' : ''} revision`}>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/25 px-2 py-1 text-xs font-bold text-emerald-50" title="Correct"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />{stats.correct}</span>
              <span className="inline-flex items-center gap-1 rounded-lg bg-rose-500/25 px-2 py-1 text-xs font-bold text-rose-50" title="Incorrect"><XCircle className="h-3.5 w-3.5" aria-hidden="true" />{stats.incorrect}</span>
              {stats.unanswered > 0 && <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2 py-1 text-xs font-bold" title="Unanswered"><HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />{stats.unanswered}</span>}
            </div>
          </Metric>

          <Metric label="Time spent" icon={<Clock className="h-4 w-4" />} note={avg ? `Avg ~${avg}s / question` : 'Standard exam timing'}>
            <span className="block text-[22px] font-black leading-tight sm:text-2xl">{timeSpentSeconds > 0 ? formatDuration(timeSpentSeconds) : 'Paced'}</span>
          </Metric>

          <Metric label="Attempt trend" icon={<TrendIcon className="h-4 w-4" />} note={`${previousBest ? `Best ${previousBest}% · ` : ''}${trend.subtext}`}>
            <span className={`block break-words text-base font-black leading-tight sm:text-lg ${trend.type === 'improved' ? 'text-emerald-200' : trend.type === 'declined' ? 'text-rose-200' : ''}`}>{trend.label}</span>
          </Metric>
        </div>
      </div>
    </section>
  );
});

interface ReviewFiltersProps {
  filter: ReviewFilter;
  onFilter: (f: ReviewFilter) => void;
  stats: ReviewStats;
  total: number;
  sections: string[];
  section: string;
  onSection: (s: string) => void;
}

const FILTER_STYLE: Record<ReviewFilter, [string, string]> = {
  all: ['bg-slate-900 text-white', 'bg-slate-50 text-slate-700'],
  incorrect: ['bg-rose-600 text-white', 'bg-rose-50 text-rose-700'],
  correct: ['bg-emerald-600 text-white', 'bg-emerald-50 text-emerald-700'],
  unanswered: ['bg-slate-600 text-white', 'bg-slate-100 text-slate-700'],
};

export const ReviewFilters = memo(({ filter, onFilter, stats, total, sections, section, onSection }: ReviewFiltersProps) => {
  const tabs: [ReviewFilter, string, number][] = [
    ['all', 'All', total],
    ['incorrect', 'Incorrect', stats.incorrect],
    ['correct', 'Correct', stats.correct],
    ...(stats.unanswered > 0 ? [['unanswered', 'Unanswered', stats.unanswered] as [ReviewFilter, string, number]] : []),
  ];
  return (
    <div className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-3 sm:space-y-0">
      <div role="tablist" aria-label="Show questions" className="flex min-w-0 flex-wrap items-center gap-1.5">
        {tabs.map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={filter === value}
            onClick={() => onFilter(value)}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-bold ${FILTER_STYLE[value][filter === value ? 0 : 1]}`}
          >
            {label}
            <span className={`rounded-md px-1.5 text-[11px] ${filter === value ? 'bg-white/20' : 'bg-black/5'}`}>{count}</span>
          </button>
        ))}
      </div>
      {sections.length > 1 && (
        <label className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-[13px] font-bold text-slate-500">Section</span>
          <select
            value={section}
            onChange={e => onSection(e.target.value)}
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-[13px] font-semibold text-slate-700 sm:w-auto"
          >
            <option value="all">All sections ({sections.length})</option>
            {sections.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      )}
    </div>
  );
});

const CELL: Record<ReviewStatus, [string, string]> = {
  correct: ['bg-emerald-600 text-white', 'bg-emerald-50 text-emerald-700 border border-emerald-200'],
  incorrect: ['bg-rose-600 text-white', 'bg-rose-50 text-rose-700 border border-rose-200'],
  unanswered: ['bg-slate-700 text-white', 'bg-slate-100 text-slate-600'],
};

interface ReviewPaletteProps {
  questions: Question[];
  answers: (number | null)[];
  visible: Set<number>;
  current: number;
  shownCount: number;
  filter: ReviewFilter;
  onJump: (index: number, outsideFilter: boolean) => void;
}

export const ReviewPalette = memo(({ questions, answers, visible, current, shownCount, filter, onJump }: ReviewPaletteProps) => (
  <section aria-label="Question palette" className="min-w-0 space-y-3 rounded-3xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-[13px] font-bold text-slate-600">
      <span className="min-w-0">Question palette · {shownCount}{filter !== 'all' ? ` ${filter}` : ''} of {questions.length}</span>
      <span className="whitespace-nowrap text-slate-400">Q{current + 1} of {questions.length}</span>
    </div>
    <div className="grid max-h-44 grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-2 overflow-y-auto p-1.5">
      {questions.map((q, i) => {
        const status = statusOf(q, answers[i]);
        const isCurrent = i === current;
        const inFilter = visible.has(i);
        return (
          <button
            key={q.id || i}
            type="button"
            onClick={() => onJump(i, !inFilter)}
            aria-current={isCurrent ? 'step' : undefined}
            aria-label={`Question ${i + 1}: ${status}`}
            className={`flex h-10 w-full items-center justify-center rounded-xl text-[13px] font-bold ${CELL[status][isCurrent ? 0 : 1]} ${
              isCurrent ? 'ring-2 ring-indigo-500 ring-offset-1' : ''} ${inFilter ? '' : 'opacity-35'}`}
          >
            {i + 1}
          </button>
        );
      })}
    </div>
  </section>
));

interface ReviewQuestionPanelProps {
  index: number;
  question: Question;
  answer: number | null;
  position: number;
  count: number;
  filter: ReviewFilter;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
}

export const ReviewQuestionPanel = memo(({ index, question, answer, position, count, filter, canPrev, canNext, onPrev, onNext }: ReviewQuestionPanelProps) => (
  <article aria-label={`Question ${index + 1}`} className="min-w-0 space-y-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:p-8">
    <QuestionMeta index={index} question={question} answer={answer} />
    <QuestionCard question={question} mode="review" selected={answer} />
    <nav aria-label="Question navigation" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
      <span className="order-first w-full text-center text-[13px] font-bold text-slate-500 sm:order-none sm:w-auto">
        {position + 1} of {count}{filter !== 'all' ? ` ${filter}` : ''}
      </span>
      <button type="button" onClick={onPrev} disabled={!canPrev} className="flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-slate-100 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-700 active:bg-slate-200 disabled:bg-slate-50 disabled:text-slate-300 sm:order-first sm:flex-none">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
      </button>
      <button type="button" onClick={onNext} disabled={!canNext} className="flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-indigo-600 px-5 py-3 text-xs font-bold uppercase tracking-wider text-white shadow-sm active:bg-indigo-700 disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none sm:flex-none">
        Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  </article>
));

const QuestionMeta = ({ index, question, answer }: { index: number; question: Question; answer: number | null }) => (
  <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
    <div className="flex min-w-0 flex-1 basis-[12rem] items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-sm font-black text-white">{index + 1}</span>
      <span className="min-w-0 break-words text-xs font-black uppercase leading-snug tracking-wider text-slate-500">{question.section || 'General section'}</span>
    </div>
    <ReviewStatusBadge status={statusOf(question, answer)} />
  </div>
);

export const ReviewListItem = memo(({ index, question, answer }: { index: number; question: Question; answer: number | null }) => (
  <article aria-label={`Question ${index + 1}`} className="min-w-0 space-y-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:p-8">
    <QuestionMeta index={index} question={question} answer={answer} />
    <QuestionCard question={question} mode="review" selected={answer} />
  </article>
));

export const ReviewEmpty = memo(({ onBack }: { onBack: () => void }) => (
  <div className="flex min-h-[60vh] flex-col items-center justify-center space-y-6 px-2 text-center">
    <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-amber-100"><AlertCircle className="h-10 w-10 text-amber-600" /></div>
    <div className="space-y-2">
      <h2 className="text-2xl font-black text-slate-900">No review data found</h2>
      <p className="font-medium text-slate-500">We couldn't find any questions to review for this session.</p>
    </div>
    <button type="button" onClick={onBack} className="flex items-center gap-2 rounded-xl bg-indigo-600 px-8 py-3 font-bold text-white">
      <ArrowLeft className="h-4 w-4" /> Back to results
    </button>
  </div>
));

interface ReviewPrintSheetProps {
  questions: Question[];
  answers: (number | null)[];
  score: number;
  total: number;
  accuracy: number;
  examType?: string;
  topicName?: string;
}

/** Off-screen A4-width copy of every question, captured for the PDF report. */
export const ReviewPrintSheet = forwardRef<HTMLDivElement, ReviewPrintSheetProps>(({ questions, answers, score, total, accuracy, examType, topicName }, ref) => (
  <div className="absolute left-[-9999px] top-0 overflow-hidden" aria-hidden="true">
    <div ref={ref} className="w-[800px] space-y-6 bg-white p-8 text-gray-900">
      <div className="mb-6 flex items-end justify-between border-b-2 border-indigo-600 pb-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-indigo-700">EduQuestAI Solutions Report</h1>
          <p className="mt-1 text-xs font-bold text-gray-500">{examType || 'Exam Paper'} {topicName ? `• ${topicName}` : ''}</p>
        </div>
        <div className="text-right">
          <span className="text-lg font-black text-indigo-600">{score} / {total} ({accuracy}%)</span>
          <p className="mt-0.5 text-[10px] uppercase tracking-widest text-gray-400">Generated {new Date().toLocaleDateString()}</p>
        </div>
      </div>
      {questions.map((q, idx) => {
        const userAnswer = answers[idx];
        const status = statusOf(q, userAnswer);
        return (
          <div key={q.id || idx} className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-2">
                <span className="text-sm font-bold text-indigo-600">{idx + 1}.</span>
                <h3 className="text-sm font-bold leading-snug text-gray-900">{q.text || (q as any).question || ''}</h3>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${status === 'unanswered' ? 'bg-gray-100 text-gray-600' : status === 'correct' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                {status === 'unanswered' ? 'Unanswered' : status === 'correct' ? 'Correct' : 'Incorrect'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {q.options.map((option, optIdx) => (
                <div key={optIdx} className={`rounded-lg border p-2 ${optIdx === q.correctAnswer ? 'border-green-500 bg-green-50 font-bold text-green-900' : optIdx === userAnswer ? 'border-red-500 bg-red-50 text-red-900' : 'border-gray-100 bg-gray-50 text-gray-700'}`}>
                  {String.fromCharCode(65 + optIdx)}) {option}
                </div>
              ))}
            </div>
            {q.explanation && (
              <div className="rounded border-l-2 border-amber-400 bg-amber-50 p-2.5 text-xs text-amber-900"><span className="font-bold">Explanation: </span>{q.explanation}</div>
            )}
          </div>
        );
      })}
    </div>
  </div>
));
