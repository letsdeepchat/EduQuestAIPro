import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Flag, Loader2, RotateCcw } from 'lucide-react';
import { Question, UserPreferences } from '../../types';
import { generateDiagram, isDiagramDrawingAvailable } from '../../services/aiService';
import { ExamTimerHeader } from './ExamTimerHeader';
import { QuestionCard } from './QuestionCard';
import { QuestionPaletteGrid } from './QuestionPaletteGrid';
import { ScoreSummaryView, ExamTally } from './ScoreSummaryView';
import { ConfirmSheet } from './ConfirmSheet';

export interface ExamSubmission {
  questions: Question[];
  answers: (number | null)[];
  score: number;
  total: number;
  timeSpentSeconds: number;
}

interface ExamPaperViewProps {
  title: string;
  /** Subject shown when a question has no category of its own. */
  subject?: string;
  mode: 'exam' | 'practice';
  questions: Question[];
  /** Questions still being written in the background. */
  pending: number;
  /** Questions that couldn't be written; offer Retry. */
  failed: number;
  onRetryFailed: () => void;
  durationSeconds: number;
  prefs: UserPreferences;
  onSubmit: (result: ExamSubmission) => void;
  onExit: () => void;
}

/**
 * The whole exam screen, built from fixed components. The AI only supplies
 * question data, so moving between questions is instant.
 */
export const ExamPaperView = memo(({ title, subject, mode, questions, pending, failed, onRetryFailed, durationSeconds, prefs, onSubmit, onExit }: ExamPaperViewProps) => {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [marked, setMarked] = useState<Record<string, true>>({});
  const [visited, setVisited] = useState<Record<string, true>>({});
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const startedAt = useRef(Date.now());
  const deadline = useMemo(() => startedAt.current + durationSeconds * 1000, [durationSeconds]);
  const submitted = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Latest values for callbacks that must stay stable (timer, memoised children).
  const live = useRef({ questions, answers, pending });
  live.current = { questions, answers, pending };

  const question = questions[Math.min(index, questions.length - 1)];
  const total = questions.length + pending;
  const isLastLoaded = index >= questions.length - 1;
  const waitingForNext = isLastLoaded && pending > 0;

  useEffect(() => {
    if (!question) return;
    setVisited(v => (v[question.id] ? v : { ...v, [question.id]: true }));
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    // Draw the next question's figure while this one is being read.
    const next = questions[index + 1];
    if (next?.diagramPrompt && !next.imageUrl && isDiagramDrawingAvailable(prefs)) {
      const t = window.setTimeout(() => { generateDiagram(next.diagramPrompt!, prefs); }, 1500);
      return () => window.clearTimeout(t);
    }
  }, [question?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = useCallback((option: number) => {
    const id = live.current.questions[index]?.id;
    if (!id) return;
    setAnswers(prev => {
      if (mode === 'practice') return prev[id] !== undefined ? prev : { ...prev, [id]: option };
      // Exam: tap the chosen option again to clear it.
      if (prev[id] === option) { const { [id]: _drop, ...rest } = prev; return rest; }
      return { ...prev, [id]: option };
    });
  }, [index, mode]);

  const finish = useCallback(() => {
    if (submitted.current) return;
    submitted.current = true;
    const { questions: qs, answers: ans, pending: still } = live.current;
    const list = qs.map(q => (ans[q.id] === undefined ? null : ans[q.id]));
    const score = qs.reduce((n, q) => n + (ans[q.id] === q.correctAnswer ? 1 : 0), 0);
    onSubmit({
      questions: qs,
      answers: list,
      score,
      total: qs.length + still,
      timeSpentSeconds: Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)),
    });
  }, [onSubmit]);

  const goPrev = useCallback(() => setIndex(i => Math.max(0, i - 1)), []);
  const goNext = useCallback(() => {
    if (index < live.current.questions.length - 1) setIndex(index + 1);
    else if (live.current.pending === 0) setConfirmOpen(true);
  }, [index]);
  const toggleMark = useCallback(() => {
    const id = live.current.questions[index]?.id;
    if (!id) return;
    setMarked(prev => {
      if (prev[id]) { const { [id]: _drop, ...rest } = prev; return rest; }
      return { ...prev, [id]: true };
    });
  }, [index]);
  const jump = useCallback((i: number) => { setIndex(i); setPaletteOpen(false); }, []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const askSubmit = useCallback(() => { setPaletteOpen(false); setConfirmOpen(true); }, []);
  const askExit = useCallback(() => setExitOpen(true), []);

  const tally: ExamTally = useMemo(() => {
    const answered = questions.filter(q => answers[q.id] !== undefined);
    return {
      total,
      loaded: questions.length,
      answered: answered.length,
      marked: questions.filter(q => marked[q.id]).length,
      correct: answered.filter(q => answers[q.id] === q.correctAnswer).length,
    };
  }, [questions, answers, marked, total]);

  if (!question) return null;
  const selected = answers[question.id];
  const isMarked = !!marked[question.id];

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      <ExamTimerHeader
        title={title}
        category={question.category || question.section || subject}
        index={index}
        total={total}
        deadline={deadline}
        onTimeUp={finish}
        onExit={askExit}
        onOpenPalette={openPalette}
        loadingMore={pending > 0}
        progress={total ? (index + 1) / total : 0}
      />

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <div key={question.id} className="mx-auto w-full max-w-3xl px-4 py-5">
          <QuestionCard
            question={question}
            number={index + 1}
            mode={mode}
            selected={selected}
            onSelect={select}
            prefs={prefs}
          />
          {isLastLoaded && pending === 0 && failed > 0 && (
            <div className="mt-5 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
              <p className="flex-1 text-[13px] text-slate-600">{failed} more question{failed === 1 ? '' : 's'} couldn't be written.</p>
              <button type="button" onClick={onRetryFailed} className="flex h-10 items-center gap-1.5 rounded-xl bg-indigo-50 px-3 text-[13px] font-semibold text-indigo-700 active:bg-indigo-100">
                <RotateCcw className="h-4 w-4" /> Retry
              </button>
            </div>
          )}
        </div>
      </div>

      <nav className="shrink-0 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]" aria-label="Question navigation">
        <div className="mx-auto grid max-w-3xl grid-cols-3 gap-2 px-3 py-2.5">
          <button
            type="button"
            onClick={goPrev}
            disabled={index === 0}
            className="flex h-12 items-center justify-center gap-1 rounded-2xl border border-slate-200 text-[14px] font-semibold text-slate-700 active:bg-slate-50 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4 shrink-0" /> Previous
          </button>
          <button
            type="button"
            onClick={toggleMark}
            aria-pressed={isMarked}
            className={`flex h-12 items-center justify-center gap-1.5 rounded-2xl border px-1 text-[13px] font-semibold leading-tight active:opacity-80 ${isMarked ? 'border-violet-300 bg-violet-50 text-violet-700' : 'border-slate-200 text-slate-700'}`}
          >
            <Flag className={`h-4 w-4 shrink-0 ${isMarked ? 'fill-violet-500 text-violet-600' : ''}`} />
            <span>{isMarked ? 'Marked' : 'Mark for Review'}</span>
          </button>
          {waitingForNext ? (
            <button type="button" disabled className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-indigo-100 text-[14px] font-semibold text-indigo-700">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading
            </button>
          ) : isLastLoaded ? (
            <button type="button" onClick={askSubmit} className="flex h-12 items-center justify-center rounded-2xl bg-slate-900 text-[14px] font-semibold text-white active:bg-slate-800">
              Submit
            </button>
          ) : (
            <button type="button" onClick={goNext} className="flex h-12 items-center justify-center gap-1 rounded-2xl bg-indigo-600 text-[14px] font-semibold text-white active:bg-indigo-700">
              Next <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
          )}
        </div>
      </nav>

      <QuestionPaletteGrid
        open={paletteOpen}
        onClose={closePalette}
        questions={questions}
        answers={answers}
        marked={marked}
        visited={visited}
        currentIndex={index}
        total={total}
        onJump={jump}
        onSubmit={askSubmit}
      />
      <ScoreSummaryView
        open={confirmOpen}
        tally={tally}
        showScore={mode === 'practice'}
        loadingMore={pending > 0}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={finish}
      />
      <ConfirmSheet
        open={exitOpen}
        title="Leave this exam?"
        message="Your answers so far will be lost."
        confirmLabel="Leave"
        cancelLabel="Stay"
        danger
        onCancel={() => setExitOpen(false)}
        onConfirm={onExit}
      />
    </div>
  );
});
ExamPaperView.displayName = 'ExamPaperView';
