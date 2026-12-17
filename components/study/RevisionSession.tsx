import React, { useMemo } from 'react';
import type { Question, UserPreferences } from '../../types';
import { ExamPaperView, type ExamSubmission } from '../exam/ExamPaperView';
import { buildRevisionSet, revisionQuestions } from '../../services/study/mistakes';

interface Props {
  kind: 'daily' | 'weekly';
  prefs: UserPreferences;
  /** The active course: only its mistakes are revised. */
  examType?: string;
  onSubmit: (questions: Question[], submission: ExamSubmission) => void;
  onExit: () => void;
}

const SECTION = 'Revision';

/**
 * A revision set from the Mistake Repository on the regular exam screen, in
 * practice mode (each answer is checked at once, with its solution). The
 * questions are the student's own past mistakes, so it needs no AI and works
 * offline.
 */
export const RevisionSession: React.FC<Props> = ({ kind, prefs, examType, onSubmit, onExit }) => {
  // Fixed when the session opens: grading must not reshuffle the paper.
  const questions = useMemo(
    () => revisionQuestions(buildRevisionSet(kind, { examType })).map(q => ({ ...q, section: SECTION })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind]);
  const sections = useMemo(() => [{ name: SECTION, planned: questions.length }], [questions.length]);

  if (questions.length === 0) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <p className="text-[16px] font-semibold text-[#1F1E1D]">Nothing to revise right now.</p>
        <button type="button" onClick={onExit} className="mt-4 rounded-lg bg-[#C96442] px-4 py-2 text-[14px] font-bold text-white">Back</button>
      </div>
    );
  }
  return (
    <ExamPaperView
      title={kind === 'daily' ? "Today's revision" : 'Weekly review'}
      subject="Revision"
      mode="practice"
      sections={sections}
      questions={questions}
      pending={0}
      failed={0}
      onRetryFailed={() => {}}
      durationSeconds={Math.max(300, questions.length * 75)}
      prefs={prefs}
      onSubmit={s => onSubmit(questions, s)}
      onExit={onExit}
    />
  );
};
