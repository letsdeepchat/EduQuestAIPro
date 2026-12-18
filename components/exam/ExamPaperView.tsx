import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Flag, Loader2, RotateCcw } from 'lucide-react';
import { Question, UserPreferences } from '../../types';
import { PlanSection } from '../../services/examPlan';
import { SectionProgress } from '../../services/questionStream';
import { generateDiagram, isDiagramDrawingAvailable } from '../../services/aiService';
import { ExamTimerHeader } from './ExamTimerHeader';
import { QuestionCard } from './QuestionCard';
import { QuestionPaletteGrid } from './QuestionPaletteGrid';
import { ScoreSummaryView, ExamTally } from './ScoreSummaryView';
import { ConfirmSheet } from './ConfirmSheet';
import { ExamToolbar, QuestionTimer } from './ExamToolbar';
import { useTranslatedQuestion } from './useTranslation';
import { layoutPaper } from './paperLayout';
import { useWakeLock } from '../../lib/wakeLock';
import { onExamBack } from '../../services/examExit';
import { isNativeApp } from '../../lib/native';

export interface ExamSubmission {
  questions: Question[];
  answers: (number | null)[];
  score: number;
  total: number;
  timeSpentSeconds: number;
  /** Ids of questions marked for review (low confidence). */
  marked: string[];
  /** Ids of questions the student opened (a skipped one they saw counts as a miss). */
  seen: string[];
}

interface ExamPaperViewProps {
  title: string;
  /** Subject shown when a question has no category of its own. */
  subject?: string;
  mode: 'exam' | 'practice';
  /** Sections and their planned sizes (fixes question numbers). */
  sections: PlanSection[];
  questions: Question[];
  /** Questions still being written in the background. */
  pending: number;
  /** Questions that couldn't be written; offer Retry. */
  failed: number;
  bySection?: Record<string, SectionProgress>;
  onRetryFailed: () => void;
  /** The student moved to this section: write its questions next. */
  onSectionFocus?: (section: string) => void;
  durationSeconds: number;
  prefs: UserPreferences;
  onSubmit: (result: ExamSubmission) => void;
  onExit: () => void;
  /** Answers, flags and time from a paper left earlier (resume). */
  initialState?: ExamProgressState;
  /** Called (throttled by the caller) whenever answers, flags or position change, so Leave can resume later. */
  onProgress?: (state: ExamProgressState) => void;
}

/** What a student has done on a paper so far. */
export interface ExamProgressState {
  answers: Record<string, number>;
  marked: string[];
  visited: string[];
  elapsedSeconds: number;
  currentId?: string | null;
}

/**
 * The whole exam screen, built from fixed components. The AI only supplies
 * question data, so moving between questions and sections is instant.
 */
export const ExamPaperView = memo(({
  title, subject, mode, sections, questions, pending, failed, bySection = {}, onRetryFailed, onSectionFocus,
  durationSeconds, prefs, onSubmit, onExit, initialState, onProgress,
}: ExamPaperViewProps) => {
  const paper = useMemo(() => layoutPaper(sections, questions), [sections, questions]);
  const { entries, total } = paper;

  const [currentId, setCurrentId] = useState<string | null>(() =>
    (initialState?.currentId && entries.some(e => e.question.id === initialState.currentId) ? initialState.currentId : entries[0]?.question.id) ?? null);
  // A section the student opened before its questions arrived.
  const [waitingSection, setWaitingSection] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>(() => ({ ...(initialState?.answers || {}) }));
  const [marked, setMarked] = useState<Record<string, true>>(() => Object.fromEntries((initialState?.marked || []).map(id => [id, true as const])));
  const [visited, setVisited] = useState<Record<string, true>>(() => Object.fromEntries((initialState?.visited || []).map(id => [id, true as const])));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const startedAt = useRef(Date.now() - Math.max(0, initialState?.elapsedSeconds || 0) * 1000);
  const deadline = useMemo(() => startedAt.current + durationSeconds * 1000, [durationSeconds]);
  const submitted = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const spent = useRef<Record<string, number>>({});
  const [language, setLanguage] = useState(prefs.language || 'English');
  useWakeLock(true); // the screen stays on for the whole test
  // Official pace: the paper's time shared by its questions (a minute when unknown).
  const perQuestion = useMemo(() => Math.min(600, Math.max(20, Math.round((durationSeconds / Math.max(1, total || 1)) / 5) * 5 || 60)), [durationSeconds, total]);

  const pos = useMemo(() => {
    const i = entries.findIndex(e => e.question.id === currentId);
    return i >= 0 ? i : 0;
  }, [entries, currentId]);
  const entry = waitingSection === null ? entries[pos] : undefined;
  const question = entry?.question;
  const currentSection = waitingSection ?? entry?.section ?? '';
  const upcoming = useMemo(() => entries.slice(pos + 1, pos + 8).map(e => e.question), [entries, pos]);
  const view = useTranslatedQuestion(prefs, question, upcoming, language);

  // Latest values for callbacks that must stay stable (timer, memoised children).
  const live = useRef({ entries, answers, pending, pos, waitingSection, paper, marked, visited });
  live.current = { entries, answers, pending, pos, waitingSection, paper, marked, visited };

  // First questions arrived, or the section being waited for got its questions.
  useEffect(() => {
    if (currentId === null && entries[0]) setCurrentId(entries[0].question.id);
    if (waitingSection !== null) {
      const first = entries.find(e => e.section === waitingSection);
      if (first) { setCurrentId(first.question.id); setWaitingSection(null); }
    }
  }, [entries, currentId, waitingSection]);

  useEffect(() => { onSectionFocus?.(currentSection); }, [currentSection, onSectionFocus]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    if (!question) return;
    setVisited(v => (v[question.id] ? v : { ...v, [question.id]: true }));
    // Draw the next question's figure while this one is being read.
    const next = entries[pos + 1]?.question;
    if (next?.diagramPrompt && !next.imageUrl && isDiagramDrawingAvailable(prefs)) {
      const t = window.setTimeout(() => { generateDiagram(next.diagramPrompt!, prefs); }, 1500);
      return () => window.clearTimeout(t);
    }
  }, [question?.id, waitingSection]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = useCallback((option: number) => {
    const id = question?.id;
    if (!id) return;
    setAnswers(prev => {
      if (mode === 'practice') return prev[id] !== undefined ? prev : { ...prev, [id]: option };
      // Exam: tap the chosen option again to clear it.
      if (prev[id] === option) { const { [id]: _drop, ...rest } = prev; return rest; }
      return { ...prev, [id]: option };
    });
  }, [question?.id, mode]);

  // One element per question, so the memoised card is not redrawn when other state changes.
  const questionTimer = useMemo(
    () => (question ? <QuestionTimer id={question.id} limit={perQuestion} spent={spent} /> : null),
    [question?.id, perQuestion], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const finish = useCallback(() => {
    if (submitted.current) return;
    submitted.current = true;
    const { entries: list, answers: ans, pending: still, marked: flagged, visited: opened } = live.current;
    const qs = list.map(e => e.question);
    onSubmit({
      questions: qs,
      answers: qs.map(q => (ans[q.id] === undefined ? null : ans[q.id])),
      score: qs.reduce((n, q) => n + (ans[q.id] === q.correctAnswer ? 1 : 0), 0),
      total: qs.length + still,
      timeSpentSeconds: Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)),
      marked: qs.filter(q => flagged[q.id]).map(q => q.id),
      seen: qs.filter(q => opened[q.id] || ans[q.id] !== undefined).map(q => q.id),
    });
  }, [onSubmit]);

  const goTo = useCallback((id: string) => { setWaitingSection(null); setCurrentId(id); }, []);

  // While waiting on a section, Previous/Next step around it.
  const neighbour = (dir: 1 | -1): string | undefined => {
    if (waitingSection === null) return entries[pos + dir]?.question.id;
    const order = paper.sections.map(s => s.name);
    const at = order.indexOf(waitingSection);
    const candidates = dir === 1 ? entries.filter(e => order.indexOf(e.section) > at) : entries.filter(e => order.indexOf(e.section) < at);
    return (dir === 1 ? candidates[0] : candidates[candidates.length - 1])?.question.id;
  };
  const prevId = neighbour(-1);
  const nextId = neighbour(1);

  const goPrev = useCallback(() => { if (prevId) goTo(prevId); }, [prevId, goTo]);
  const goNext = useCallback(() => { if (nextId) goTo(nextId); }, [nextId, goTo]);
  const toggleMark = useCallback(() => {
    const id = question?.id;
    if (!id) return;
    setMarked(prev => {
      if (prev[id]) { const { [id]: _drop, ...rest } = prev; return rest; }
      return { ...prev, [id]: true };
    });
  }, [question?.id]);

  const openSection = useCallback((name: string) => {
    const { entries: list, answers: ans } = live.current;
    const inSection = list.filter(e => e.section === name);
    const target = inSection.find(e => ans[e.question.id] === undefined) || inSection[0];
    if (target) goTo(target.question.id);
    else setWaitingSection(name);
  }, [goTo]);

  const jump = useCallback((id: string) => { goTo(id); setPaletteOpen(false); }, [goTo]);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const askSubmit = useCallback(() => { setPaletteOpen(false); setConfirmOpen(true); }, []);
  const askExit = useCallback(() => setExitOpen(true), []);

  // System back button / back gesture: the same Stay / Leave sheet as the Cancel button.
  // A second back while the sheet is open means Stay.
  useEffect(() => onExamBack(() => {
    setPaletteOpen(false);
    setConfirmOpen(false);
    setExitOpen(open => !open);
  }), []);
  // Web browsers: guard the history entry so a back swipe opens the sheet instead of leaving.
  useEffect(() => {
    if (isNativeApp() || typeof window === 'undefined' || !window.history?.pushState) return;
    window.history.pushState({ eqExam: true }, '');
    const onPop = () => { window.history.pushState({ eqExam: true }, ''); setExitOpen(true); };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (window.history.state?.eqExam) window.history.back();
    };
  }, []);

  // Progress for resume (answers, flags, time, position).
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;
  useEffect(() => {
    progressRef.current?.({
      answers, marked: Object.keys(marked), visited: Object.keys(visited),
      elapsedSeconds: Math.round((Date.now() - startedAt.current) / 1000), currentId,
    });
  }, [answers, marked, visited, currentId]);

  const answeredBySection = useMemo(() => {
    const out: Record<string, number> = {};
    entries.forEach(e => { if (answers[e.question.id] !== undefined) out[e.section] = (out[e.section] || 0) + 1; });
    return out;
  }, [entries, answers]);
  const loadingBySection = useMemo(() => {
    const out: Record<string, boolean> = {};
    Object.entries(bySection).forEach(([k, v]) => { out[k] = v.pending > 0; });
    return out;
  }, [bySection]);

  const tally: ExamTally = useMemo(() => {
    const qs = entries.map(e => e.question);
    const answered = qs.filter(q => answers[q.id] !== undefined);
    return {
      total,
      loaded: qs.length,
      answered: answered.length,
      marked: qs.filter(q => marked[q.id]).length,
      correct: answered.filter(q => answers[q.id] === q.correctAnswer).length,
    };
  }, [entries, answers, marked, total]);

  if (!entries.length) return null;
  const multiSection = paper.sections.length > 1;
  const sectionState = bySection[currentSection];
  const number = entry?.number ?? ((paper.sections.find(s => s.name === waitingSection)?.offset ?? 0) + 1);
  const isMarked = question ? !!marked[question.id] : false;
  const atEnd = !nextId;
  const waitingForMore = atEnd && pending > 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      <ExamTimerHeader
        title={title}
        category={question?.category || (multiSection ? undefined : question?.section || subject)}
        index={number - 1}
        total={total}
        deadline={deadline}
        onTimeUp={finish}
        onExit={askExit}
        onOpenPalette={openPalette}
        loadingMore={pending > 0}
        progress={total ? number / total : 0}
        language={language}
        onLanguage={setLanguage}
      />
      <ExamToolbar sections={paper.sections} current={currentSection} answeredBySection={answeredBySection} loadingBySection={loadingBySection}
        onSection={openSection} />

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <div className="mx-auto w-full max-w-3xl px-4 py-5">
          {question && (view.translating || view.error) && (
            <p role="status" className="mb-3 flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-[13px] font-medium text-indigo-800">
              {view.translating && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}{view.error || `Translating into ${language}…`}
            </p>
          )}
          {question ? (
            <QuestionCard key={question.id} question={view.question || question} number={number} mode={mode} selected={answers[question.id]} onSelect={select} prefs={prefs}
              timer={questionTimer} />
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center" role="status">
              {sectionState && sectionState.pending === 0 && sectionState.failed > 0 ? (
                <>
                  <p className="text-[15px] font-semibold text-slate-800">Couldn't write the {waitingSection} questions.</p>
                  <button type="button" onClick={onRetryFailed} className="flex h-11 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-[14px] font-semibold text-white"><RotateCcw className="h-4 w-4" /> Retry</button>
                </>
              ) : (
                <>
                  <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
                  <p className="text-[15px] font-semibold text-slate-800">Writing {waitingSection || 'these'} questions…</p>
                  <p className="text-[13px] text-slate-500">They'll appear here in a few seconds. You can answer other sections meanwhile.</p>
                </>
              )}
            </div>
          )}
          {question && atEnd && pending === 0 && failed > 0 && (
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
            disabled={!prevId}
            className="flex h-12 items-center justify-center gap-1 rounded-2xl border border-slate-200 text-[14px] font-semibold text-slate-700 active:bg-slate-50 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4 shrink-0" /> Previous
          </button>
          <button
            type="button"
            onClick={toggleMark}
            disabled={!question}
            aria-pressed={isMarked}
            className={`flex h-12 items-center justify-center gap-1.5 rounded-2xl border px-1 text-[13px] font-semibold leading-tight active:opacity-80 disabled:opacity-40 ${isMarked ? 'border-violet-300 bg-violet-50 text-violet-700' : 'border-slate-200 text-slate-700'}`}
          >
            <Flag className={`h-4 w-4 shrink-0 ${isMarked ? 'fill-violet-500 text-violet-600' : ''}`} />
            <span>{isMarked ? 'Marked' : 'Mark for Review'}</span>
          </button>
          {waitingForMore ? (
            <button type="button" disabled className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-indigo-100 text-[14px] font-semibold text-indigo-700">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading
            </button>
          ) : atEnd ? (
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
        sections={paper.sections}
        answers={answers}
        marked={marked}
        visited={visited}
        currentId={question?.id ?? null}
        loadingBySection={loadingBySection}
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
        title={mode === 'exam' ? 'Leave this exam?' : 'Leave this practice?'}
        message={onProgress ? 'Your answers so far are saved on this device. Open the same paper again later to carry on.' : 'Your answers so far will be lost.'}
        confirmLabel="Leave"
        cancelLabel="Stay"
        danger
        onCancel={() => setExitOpen(false)}
        onConfirm={() => {
          setExitOpen(false);
          onProgress?.({ answers, marked: Object.keys(marked), visited: Object.keys(visited), elapsedSeconds: Math.round((Date.now() - startedAt.current) / 1000), currentId });
          onExit();
        }}
      />
    </div>
  );
});
ExamPaperView.displayName = 'ExamPaperView';
