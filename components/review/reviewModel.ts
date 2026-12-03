import type { Question } from '../../types';

/** Pure data for the Review & Solutions screen; the components only render it. */
export type ReviewStatus = 'correct' | 'incorrect' | 'unanswered';
export type ReviewFilter = 'all' | ReviewStatus;
export type ReviewViewMode = 'stepped' | 'list';

export interface ReviewStats {
  correct: number;
  incorrect: number;
  unanswered: number;
}

export interface AttemptTrend {
  label: string;
  subtext: string;
  type: 'initial' | 'improved' | 'declined' | 'equal';
}

export const statusOf = (q: Question, answer: number | null | undefined): ReviewStatus =>
  answer === null || answer === undefined ? 'unanswered' : answer === q.correctAnswer ? 'correct' : 'incorrect';

export const reviewStats = (questions: Question[], answers: (number | null)[]): ReviewStats => {
  const stats: ReviewStats = { correct: 0, incorrect: 0, unanswered: 0 };
  questions.forEach((q, i) => { stats[statusOf(q, answers[i])]++; });
  return stats;
};

export const accuracyOf = (score: number, total: number) => (total > 0 ? Math.round((score / total) * 100) : 0);

export const sectionOf = (q: Question) => q.section || 'General';

export const sectionsOf = (questions: Question[]) => Array.from(new Set(questions.map(sectionOf)));

/** Indices of the questions that match the status tab and the section. */
export const filterIndices = (questions: Question[], answers: (number | null)[], filter: ReviewFilter, section: string): number[] =>
  questions
    .map((_, i) => i)
    .filter(i => (section === 'all' || sectionOf(questions[i]) === section) && (filter === 'all' || statusOf(questions[i], answers[i]) === filter));

/** The next wrong answer after `from`, wrapping round to the first one; null when there are none. */
export const nextMistakeIndex = (questions: Question[], answers: (number | null)[], from: number): number | null => {
  const wrong = questions.map((_, i) => i).filter(i => statusOf(questions[i], answers[i]) === 'incorrect');
  if (!wrong.length) return null;
  return wrong.find(i => i > from) ?? wrong[0];
};

export const attemptTrend = (accuracy: number, attemptNumber?: number, previous?: number): AttemptTrend => {
  const attempt = attemptNumber || 1;
  if (attempt <= 1 || previous === undefined) {
    return { label: 'Baseline set', subtext: 'Attempt #1 · your starting benchmark', type: 'initial' };
  }
  const diff = accuracy - previous;
  if (diff > 0) return { label: `+${diff}% better`, subtext: `vs attempt #${attempt - 1} (${previous}%)`, type: 'improved' };
  if (diff < 0) return { label: `${diff}% vs last`, subtext: `Attempt #${attempt - 1} was ${previous}%`, type: 'declined' };
  return { label: 'Steady', subtext: `Matched attempt #${attempt - 1} (${previous}%)`, type: 'equal' };
};

export const formatDuration = (secs: number) => {
  if (!secs || secs <= 0) return 'N/A';
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  if (m === 0) return `${s}s`;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
};
