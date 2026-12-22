import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { anySavedPaper, missingBySection, paperKey, savePaper, type CachedPaper } from '../services/paperCache';
import { STARTER_SIZE, BATCH_SIZE, combineStarters } from '../services/examPlan';
import type { ExamProgressState } from './exam/ExamPaperView';
import { Question, Topic, UserPreferences, SyllabusData } from '../types';
import { clearCooldowns, generateQuestions, getProviderChain } from '../services/aiService';
import { BatchJob, planExam } from '../services/examPlan';
import { StreamContext } from '../services/questionStream';
import { useQuestionStream } from './exam/useQuestionStream';
import { ExamPaperView, ExamSubmission } from './exam/ExamPaperView';
import { ExamErrorView, ExamLoadingView } from './exam/ExamStatusViews';
import { focusFor, type WeakConcept } from '../services/weakAreas';
import { takeMockStarter, writeStarters } from '../services/mockPrefetch';

interface QuizProps {
  topic?: Topic;
  prefs: UserPreferences;
  syllabus?: SyllabusData | null;
  isMock?: boolean;
  onComplete: (score: number, questions: Question[], userAnswers: (number | null)[], totalOverride?: number, timeSpentSeconds?: number, marked?: string[], seen?: string[]) => void;
  /** Concepts missed in past papers on this device; revised in this paper. */
  weakConcepts?: WeakConcept[];
  onCancel: () => void;
  /** Opens AI Core settings from the error screen. */
  onOpenSettings?: () => void;
  /** A paper saved on this device: opened as it is (answers kept), only missing questions are written. */
  cached?: CachedPaper | null;
  /** The id the paper is saved under (for Retake on the result screen). */
  onPaperId?: (id: string) => void;
  /** Opens another saved paper (offered when no AI model answers). */
  onOpenSaved?: (paper: CachedPaper) => void;
}

/** Time for one model to write a starter request that covers several sections. */
const COMBINED_TIMEOUT_MS = 45000;

/** Jobs for the questions a saved paper still lacks: a starter for an empty section, then batches. */
const jobsFor = (missing: { section: string; count: number }[], have: (section: string) => number): BatchJob[] => {
  const starters: BatchJob[] = [];
  const rest: BatchJob[] = [];
  missing.forEach(({ section, count }) => {
    let left = count;
    if (!have(section)) { const n = Math.min(STARTER_SIZE, left); starters.push({ section, count: n, starter: true }); left -= n; }
    for (; left > 0; left -= BATCH_SIZE) rest.push({ section, count: Math.min(BATCH_SIZE, left) });
  });
  return [...starters, ...rest];
};

/**
 * Exam container: plans the paper, writes a few starter questions for every
 * section in parallel, fills the rest in the background (the section the
 * student is in first) and shows everything in the pre-built exam components.
 */
const NO_WEAK: WeakConcept[] = [];

const Quiz: React.FC<QuizProps> = ({ topic, prefs, syllabus: latestSyllabus, isMock = false, onComplete, onCancel, onOpenSettings, weakConcepts = NO_WEAK, cached, onPaperId, onOpenSaved }) => {
  const [runKey, setRunKey] = useState(0);
  // The paper keeps the syllabus it was started with. The detailed research can
  // finish while it is being written; taking its result here would plan the
  // paper again and throw away the questions already on screen.
  const [syllabus] = useState(latestSyllabus);
  const fresh = useMemo(() => planExam(isMock, syllabus, topic?.section || ''), [isMock, syllabus, topic?.section]);
  // A saved paper keeps its own sections and time; only what it lacks is written.
  const initial = useMemo(() => cached?.questions || [], [cached]);
  const plan = useMemo(() => {
    if (!cached) {
      // OpenRouter streams, so several sections can share a request; elsewhere small parallel ones are quicker.
      return getProviderChain(prefs)[0]?.provider === 'openrouter' ? { ...fresh, jobs: combineStarters(fresh.jobs) } : fresh;
    }
    const missing = missingBySection(cached.sections, cached.questions);
    const have = (sec: string) => cached.questions.filter(q => (q.section || '') === sec).length;
    return { total: cached.sections.reduce((a, s) => a + s.planned, 0), durationSeconds: cached.durationSeconds, sections: cached.sections, jobs: jobsFor(missing, have) };
  }, [cached, fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const paperId = useRef(cached?.id || `paper-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  const createdAt = useRef(cached?.createdAt || Date.now());
  const progressState = useRef<ExamProgressState | undefined>(cached?.progress);
  useEffect(() => { onPaperId?.(paperId.current); }, [onPaperId]);

  const targetTopic: Topic = useMemo(() => topic || {
    id: 'full-mock',
    name: syllabus?.title || `${prefs.examType} Mock Test`,
    description: 'Full exam simulation',
    section: 'Mock',
  }, [topic, syllabus?.title, prefs.examType]);

  // Revision of past mistakes: concepts for the section being written (or this chapter's section).
  const generate = useCallback((job: BatchJob, ctx: StreamContext) => {
    const section = isMock && job.section ? job.section : undefined;
    const focus = focusFor(weakConcepts, section || (isMock ? undefined : topic?.section));
    // Mock test: the first questions of each section were written in the background.
    if (isMock && job.starter && syllabus) {
      const ready: Question[] = [];
      const missing: { section: string; count: number }[] = [];
      for (const part of job.split || [{ section: job.section, count: job.count }]) {
        const qs = takeMockStarter(prefs, syllabus, part.section, part.count);
        if (qs) ready.push(...qs.map(q => ({ ...q, section: part.section }))); else missing.push(part);
      }
      if (!missing.length) return Promise.resolve(ready);
      if (job.split) {
        ready.forEach(ctx.onQuestion);
        const rest: BatchJob = missing.length === 1
          ? { ...missing[0], starter: true }
          : { section: missing[0].section, count: missing.reduce((n, p) => n + p.count, 0), starter: true, split: missing };
        return writeStarters(targetTopic, prefs, syllabus, rest, { ...ctx, focus: focusFor(weakConcepts), timeoutMs: COMBINED_TIMEOUT_MS })
          .then(qs => [...ready, ...qs]);
      }
    }
    return generateQuestions(targetTopic, prefs, job.count, syllabus, section, { ...ctx, focus, fast: job.starter });
  }, [targetTopic, prefs, syllabus, isMock, weakConcepts, topic?.section]);

  const stream = useQuestionStream(plan.jobs, generate, runKey, initial);
  const { retryFailed: streamRetryFailed, prioritize, questions } = stream;

  // Save the paper on the device as it is written (every batch), and the student's progress on it.
  const title0 = isMock ? (syllabus?.title || `${prefs.examType} Mock Test`) : (topic?.name || 'Practice');
  const record = useCallback((extra: Partial<CachedPaper> = {}): CachedPaper => ({
    id: paperId.current,
    key: paperKey(prefs, isMock ? 'mock' : 'practice', topic?.id),
    title: title0,
    mode: isMock ? 'mock' : 'practice',
    sections: plan.sections,
    durationSeconds: plan.durationSeconds,
    questions: stream.questions,
    complete: stream.questions.length >= plan.total,
    createdAt: createdAt.current,
    updatedAt: Date.now(),
    progress: progressState.current,
    attempts: cached?.attempts || 0,
    ...extra,
  }), [prefs, isMock, topic?.id, title0, plan, stream.questions, cached?.attempts]);
  const latest = useRef(record);
  latest.current = record;
  useEffect(() => {
    if (!stream.questions.length) return;
    const t = setTimeout(() => { savePaper(latest.current()).catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [stream.questions]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onProgress = useCallback((p: ExamProgressState) => {
    progressState.current = p;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { savePaper(latest.current()).catch(() => {}); }, 800);
  }, []);
  const leave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (latest.current().questions.length) savePaper(latest.current()).catch(() => {});
    onCancel();
  }, [onCancel]);

  const retry = useCallback(() => {
    clearCooldowns();
    setRunKey(k => k + 1);
  }, []);

  const retryFailed = useCallback(() => {
    clearCooldowns();
    streamRetryFailed();
  }, [streamRetryFailed]);

  const submit = useCallback(({ questions: paper, answers, score, total, timeSpentSeconds, marked, seen }: ExamSubmission) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    progressState.current = undefined;
    savePaper(latest.current({ progress: undefined, attempts: (cached?.attempts || 0) + 1 })).catch(() => {});
    onComplete(score, paper, answers, total, timeSpentSeconds, marked, seen);
  }, [onComplete, cached?.attempts]);

  const title = isMock ? (syllabus?.title || `${prefs.examType} Mock Test`) : (topic?.name || 'Practice');

  // No model answered: offer a finished paper of this exam from the device.
  const [fallback, setFallback] = useState<CachedPaper | null>(null);
  useEffect(() => {
    if (stream.phase !== 'error' || !onOpenSaved) return;
    let alive = true;
    anySavedPaper(prefs).then(p => { if (alive) setFallback(p); }).catch(() => {});
    return () => { alive = false; };
  }, [stream.phase, onOpenSaved, prefs]);

  if (stream.phase === 'error') {
    return (
      <ExamErrorView error={stream.error} onRetry={retry} onBack={onCancel} onOpenSettings={onOpenSettings}
        savedTitle={fallback?.title} onOpenSaved={fallback && onOpenSaved ? () => onOpenSaved(fallback) : undefined} />
    );
  }
  if (stream.phase === 'loading' || questions.length === 0) {
    return (
      <ExamLoadingView
        title={title}
        onCancel={onCancel}
        examName={prefs.examType}
        sectionCount={plan.sections.length}
        weakConcepts={focusFor(weakConcepts, isMock ? undefined : topic?.section, 3)}
        mock={isMock}
      />
    );
  }
  return (
    <ExamPaperView
      key={runKey}
      title={title}
      subject={topic?.section || prefs.subject}
      mode={isMock ? 'exam' : 'practice'}
      sections={plan.sections}
      questions={questions}
      pending={stream.pending}
      failed={stream.failed}
      bySection={stream.bySection}
      onRetryFailed={retryFailed}
      onSectionFocus={prioritize}
      durationSeconds={plan.durationSeconds}
      prefs={prefs}
      onSubmit={submit}
      onExit={leave}
      initialState={cached?.progress}
      onProgress={onProgress}
    />
  );
};

export default Quiz;
