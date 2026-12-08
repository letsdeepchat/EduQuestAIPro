import React, { useCallback, useMemo, useState } from 'react';
import { Question, Topic, UserPreferences, SyllabusData } from '../types';
import { clearCooldowns, generateQuestions } from '../services/aiService';
import { BatchJob, planExam } from '../services/examPlan';
import { StreamContext } from '../services/questionStream';
import { useQuestionStream } from './exam/useQuestionStream';
import { ExamPaperView, ExamSubmission } from './exam/ExamPaperView';
import { ExamErrorView, ExamLoadingView } from './exam/ExamStatusViews';
import { focusFor, type WeakConcept } from '../services/weakAreas';
import { takeMockStarter } from '../services/mockPrefetch';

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
}

/**
 * Exam container: plans the paper, writes a few starter questions for every
 * section in parallel, fills the rest in the background (the section the
 * student is in first) and shows everything in the pre-built exam components.
 */
const NO_WEAK: WeakConcept[] = [];

const Quiz: React.FC<QuizProps> = ({ topic, prefs, syllabus, isMock = false, onComplete, onCancel, onOpenSettings, weakConcepts = NO_WEAK }) => {
  const [runKey, setRunKey] = useState(0);
  const plan = useMemo(() => planExam(isMock, syllabus, topic?.section || ''), [isMock, syllabus, topic?.section]);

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
      const ready = takeMockStarter(prefs, syllabus, job.section, job.count);
      if (ready) return Promise.resolve(ready);
    }
    return generateQuestions(targetTopic, prefs, job.count, syllabus, section, { ...ctx, focus, fast: job.starter });
  }, [targetTopic, prefs, syllabus, isMock, weakConcepts, topic?.section]);

  const stream = useQuestionStream(plan.jobs, generate, runKey);
  const { retryFailed: streamRetryFailed, prioritize, questions } = stream;

  const retry = useCallback(() => {
    clearCooldowns();
    setRunKey(k => k + 1);
  }, []);

  const retryFailed = useCallback(() => {
    clearCooldowns();
    streamRetryFailed();
  }, [streamRetryFailed]);

  const submit = useCallback(({ questions: paper, answers, score, total, timeSpentSeconds, marked, seen }: ExamSubmission) => {
    onComplete(score, paper, answers, total, timeSpentSeconds, marked, seen);
  }, [onComplete]);

  const title = isMock ? (syllabus?.title || `${prefs.examType} Mock Test`) : (topic?.name || 'Practice');

  if (stream.phase === 'error') {
    return <ExamErrorView error={stream.error} onRetry={retry} onBack={onCancel} onOpenSettings={onOpenSettings} />;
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
      onExit={onCancel}
    />
  );
};

export default Quiz;
