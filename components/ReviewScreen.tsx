import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Question } from '../types';
import {
  ReviewEmpty, ReviewFilters, ReviewHeader, ReviewListItem, ReviewPalette, ReviewPrintSheet, ReviewQuestionPanel, ReviewSummary,
} from './review/ReviewCards';
import {
  ReviewFilter, ReviewViewMode, accuracyOf, attemptTrend, filterIndices, nextMistakeIndex, reviewStats, sectionsOf,
} from './review/reviewModel';
import { downloadReviewPdf } from './review/reviewPdf';

interface ReviewScreenProps {
  questions: Question[];
  userAnswers: (number | null)[];
  score: number;
  total: number;
  timeSpentSeconds?: number;
  topicName?: string;
  examType?: string;
  attemptNumber?: number;
  previousBestPercentage?: number;
  previousAttemptPercentage?: number;
  onBack: () => void;
}

/**
 * Review & Solutions. All layout lives in the pre-built pieces under
 * components/review; this screen only holds the state (filter, section,
 * current question, view mode) and the PDF export.
 */
const ReviewScreen: React.FC<ReviewScreenProps> = ({
  questions,
  userAnswers,
  score,
  total,
  timeSpentSeconds = 0,
  topicName,
  examType,
  attemptNumber,
  previousBestPercentage,
  previousAttemptPercentage,
  onBack,
}) => {
  const printRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);
  const [current, setCurrent] = useState(0);
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [section, setSection] = useState('all');
  const [viewMode, setViewMode] = useState<ReviewViewMode>('stepped');

  const accuracy = accuracyOf(score, total);
  const stats = useMemo(() => reviewStats(questions, userAnswers), [questions, userAnswers]);
  const sections = useMemo(() => sectionsOf(questions), [questions]);
  const shown = useMemo(() => filterIndices(questions, userAnswers, filter, section), [questions, userAnswers, filter, section]);
  const shownSet = useMemo(() => new Set(shown), [shown]);
  const trend = useMemo(() => attemptTrend(accuracy, attemptNumber, previousAttemptPercentage), [accuracy, attemptNumber, previousAttemptPercentage]);

  // Keep the current question inside the filtered set.
  useEffect(() => {
    if (shown.length > 0 && !shownSet.has(current)) setCurrent(shown[0]);
  }, [shown, shownSet, current]);

  const position = shown.indexOf(current);
  const canPrev = position > 0;
  const canNext = position >= 0 && position < shown.length - 1;
  const goPrev = useCallback(() => { if (canPrev) setCurrent(shown[position - 1]); }, [canPrev, shown, position]);
  const goNext = useCallback(() => { if (canNext) setCurrent(shown[position + 1]); }, [canNext, shown, position]);

  useEffect(() => {
    if (viewMode !== 'stepped') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewMode, goNext, goPrev]);

  const showQuestion = useCallback((index: number) => {
    setCurrent(index);
    setViewMode('stepped');
    requestAnimationFrame(() => panelRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
  }, []);

  const jumpFromPalette = useCallback((index: number, outsideFilter: boolean) => {
    if (outsideFilter) {
      setFilter('all');
      setSection('all');
    }
    setCurrent(index);
  }, []);

  const nextMistake = useCallback(() => {
    const index = nextMistakeIndex(questions, userAnswers, current);
    if (index === null) return;
    if (filter !== 'all' && filter !== 'incorrect') setFilter('all');
    if (section !== 'all') setSection('all');
    showQuestion(index);
  }, [questions, userAnswers, current, filter, section, showQuestion]);

  const download = useCallback(async () => {
    setExporting(true);
    try {
      await downloadReviewPdf(printRef.current, { questions, answers: userAnswers, score, total, accuracy, examType, topicName });
    } finally {
      setExporting(false);
    }
  }, [questions, userAnswers, score, total, accuracy, examType, topicName]);

  if (!questions || questions.length === 0) return <ReviewEmpty onBack={onBack} />;

  const question = questions[current];

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4 pb-16 sm:space-y-6">
      <ReviewHeader
        examType={examType}
        topicName={topicName}
        viewMode={viewMode}
        onViewMode={setViewMode}
        onBack={onBack}
        onDownload={download}
        exporting={exporting}
      />

      <ReviewSummary
        accuracy={accuracy}
        score={score}
        total={total}
        stats={stats}
        timeSpentSeconds={timeSpentSeconds}
        trend={trend}
        previousBest={previousBestPercentage}
        onNextMistake={nextMistake}
      />

      <ReviewFilters filter={filter} onFilter={setFilter} stats={stats} total={questions.length} sections={sections} section={section} onSection={setSection} />

      {shown.length === 0 && (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-[14px] text-slate-500">No questions match this filter.</p>
      )}

      {viewMode === 'stepped' && shown.length > 0 && question && (
        <div className="space-y-4">
          <ReviewPalette questions={questions} answers={userAnswers} visible={shownSet} current={current} shownCount={shown.length} filter={filter} onJump={jumpFromPalette} />
          <div ref={panelRef} className="scroll-mt-3">
            <ReviewQuestionPanel
              index={current}
              question={question}
              answer={userAnswers[current] ?? null}
              position={Math.max(0, position)}
              count={shown.length}
              filter={filter}
              canPrev={canPrev}
              canNext={canNext}
              onPrev={goPrev}
              onNext={goNext}
            />
          </div>
        </div>
      )}

      {viewMode === 'list' && (
        <div className="space-y-4 sm:space-y-6">
          {shown.map(i => <ReviewListItem key={questions[i].id || i} index={i} question={questions[i]} answer={userAnswers[i] ?? null} />)}
        </div>
      )}

      <div className="flex justify-center pt-2 sm:pt-6">
        <button
          type="button"
          onClick={onBack}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3.5 text-center text-xs font-black uppercase tracking-wider text-white shadow-lg active:bg-indigo-700 sm:w-auto sm:px-10"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to dashboard
        </button>
      </div>

      <ReviewPrintSheet ref={printRef} questions={questions} answers={userAnswers} score={score} total={total} accuracy={accuracy} examType={examType} topicName={topicName} />
    </div>
  );
};

export default ReviewScreen;
