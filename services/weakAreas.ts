import type { LocalExamPaper } from './localHistory';

/**
 * Weak areas from the papers saved on this device. A wrong or skipped answer
 * counts as a miss; a correct answer that was marked for review counts as half
 * a miss (low confidence); a later correct answer pays some of it back. Recent
 * papers weigh more (half-life two weeks).
 */
export interface WeakConcept {
  concept: string;
  section?: string;
  misses: number;
  seen: number;
  score: number;
  lastMissed: number;
}

const HALF_LIFE_DAYS = 14;
const norm = (s?: string) => (s || '').trim().toLowerCase();

export function findWeakConcepts(
  papers: LocalExamPaper[],
  filter: { examType?: string; section?: string; limit?: number; now?: number } = {},
): WeakConcept[] {
  const now = filter.now ?? Date.now();
  const byKey = new Map<string, WeakConcept>();
  const relevant = papers.filter(p =>
    (!filter.examType || norm(p.examType) === norm(filter.examType)));

  for (const paper of relevant) {
    const weight = Math.pow(0.5, Math.max(0, now - paper.timestamp) / (HALF_LIFE_DAYS * 86400000));
    const marked = new Set(paper.marked || []);
    const seen = paper.seen ? new Set(paper.seen) : null;
    paper.questions.forEach((q, i) => {
      const section = q.section || paper.section;
      if (filter.section && section && norm(section) !== norm(filter.section)) return;
      const name = (q.concept || q.category || (paper.mode === 'practice' ? paper.topicName : '') || section || '').trim();
      if (!name) return;
      const key = `${norm(section)}|${norm(name)}`;
      const entry = byKey.get(key) || { concept: name, section, misses: 0, seen: 0, score: 0, lastMissed: 0 };
      const answer = paper.userAnswers[i];
      // A question the student never opened (paper submitted early) says nothing.
      if ((answer === null || answer === undefined) && seen && !seen.has(q.id)) return;
      const wrong = answer === null || answer === undefined || answer !== q.correctAnswer;
      const unsure = !wrong && marked.has(q.id);
      entry.seen += 1;
      if (wrong || unsure) {
        entry.misses += wrong ? 1 : 0.5;
        entry.score += weight * (wrong ? 1 : 0.5);
        entry.lastMissed = Math.max(entry.lastMissed, paper.timestamp);
      } else {
        entry.score -= weight * 0.5;
      }
      byKey.set(key, entry);
    });
  }

  return [...byKey.values()]
    .filter(w => w.misses >= 0.5 && w.score > 0.3)
    .sort((a, b) => b.score - a.score || b.lastMissed - a.lastMissed)
    .slice(0, filter.limit ?? 6);
}

/** Concepts to revise in a batch for one section (or the whole paper). */
export const focusFor = (weak: WeakConcept[], section?: string, max = 4): string[] =>
  weak
    .filter(w => !section || !w.section || norm(w.section) === norm(section))
    .slice(0, max)
    .map(w => w.concept);
