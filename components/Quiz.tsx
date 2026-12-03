import React, { useCallback, useMemo, useState } from 'react';
import { Question, Topic, UserPreferences, SyllabusData } from '../types';
import { clearCooldowns, generateQuestions } from '../services/aiService';
import { BatchJob, planExam } from '../services/examPlan';
import { StreamContext } from '../services/questionStream';
import { useQuestionStream } from './exam/useQuestionStream';
import { ExamPaperView, ExamSubmission } from './exam/ExamPaperView';
import { ExamErrorView, ExamLoadingView } from './exam/ExamStatusViews';

interface QuizProps {
  topic?: Topic;
  prefs: UserPreferences;
  syllabus?: SyllabusData | null;
  isMock?: boolean;
  onComplete: (score: number, questions: Question[], userAnswers: (number | null)[], totalOverride?: number, timeSpentSeconds?: number) => void;
  onCancel: () => void;
  /** Opens AI Core settings from the error screen. */
  onOpenSettings?: () => void;
}

/**
 * Exam container: plans the paper, streams questions in small batches (the
 * first ones in seconds, the rest in the background) and shows them in the
 * pre-built exam components.
 */
const Quiz: React.FC<QuizProps> = ({ topic, prefs, syllabus, isMock = false, onComplete, onCancel, onOpenSettings }) => {
  const [runKey, setRunKey] = useState(0);
  const plan = useMemo(() => planExam(isMock, syllabus), [isMock, syllabus]);

  const targetTopic: Topic = useMemo(() => topic || {
    id: 'full-mock',
    name: syllabus?.title || `${prefs.examType} Mock Test`,
    description: 'Full exam simulation',
    section: 'Mock',
  }, [topic, syllabus?.title, prefs.examType]);

  const generate = useCallback((job: BatchJob, ctx: StreamContext) =>
    generateQuestions(targetTopic, prefs, job.count, syllabus, job.section, ctx), [targetTopic, prefs, syllabus]);

  const stream = useQuestionStream(plan.jobs, generate, runKey);
  const { retryFailed: streamRetryFailed, questions } = stream;

  const retry = useCallback(() => {
    clearCooldowns();
    setRunKey(k => k + 1);
  }, []);

  const retryFailed = useCallback(() => {
    clearCooldowns();
    streamRetryFailed();
  }, [streamRetryFailed]);

  const submit = useCallback(({ questions: paper, answers, score, total, timeSpentSeconds }: ExamSubmission) => {
    onComplete(score, paper, answers, total, timeSpentSeconds);
  }, [onComplete]);

  const title = isMock ? (syllabus?.title || `${prefs.examType} Mock Test`) : (topic?.name || 'Practice');

  if (stream.phase === 'error') {
    return <ExamErrorView error={stream.error} onRetry={retry} onBack={onCancel} onOpenSettings={onOpenSettings} />;
  }
  if (stream.phase === 'loading' || questions.length === 0) {
    return <ExamLoadingView title={title} onCancel={onCancel} />;
  }
  return (
    <ExamPaperView
      key={runKey}
      title={title}
      subject={topic?.section || prefs.subject}
      mode={isMock ? 'exam' : 'practice'}
      questions={questions}
      pending={stream.pending}
      failed={stream.failed}
      onRetryFailed={retryFailed}
      durationSeconds={plan.durationSeconds}
      prefs={prefs}
      onSubmit={submit}
      onExit={onCancel}
    />
  );
};

export default Quiz;
