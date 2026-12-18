import { digestPaper, type LocalExamPaper, type PaperSummary } from './localHistory';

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
  papers: (LocalExamPaper | PaperSummary)[],
  filter: { examType?: string; section?: string; limit?: number; now?: number } = {},
): WeakConcept[] {
  const now = filter.now ?? Date.now();
  const byKey = new Map<string, WeakConcept>();
  const relevant = papers.filter(p =>
    (!filter.examType || norm(p.examType) === norm(filter.examType)));

  for (const paper of relevant) {
    const weight = Math.pow(0.5, Math.max(0, now - paper.timestamp) / (HALF_LIFE_DAYS * 86400000));
    // Saved papers are listed with a digest; a full paper is digested here.
    const marks = 'digest' in paper && Array.isArray(paper.digest) ? paper.digest : digestPaper(paper as LocalExamPaper);
    for (const [sec, name, outcome] of marks) {
      const section = sec || undefined;
      if (filter.section && section && norm(section) !== norm(filter.section)) continue;
      const key = `${norm(section)}|${norm(name)}`;
      const entry = byKey.get(key) || { concept: name, section, misses: 0, seen: 0, score: 0, lastMissed: 0 };
      entry.seen += 1;
      if (outcome !== 'c') {
        const miss = outcome === 'w' ? 1 : 0.5;
        entry.misses += miss;
        entry.score += weight * miss;
        entry.lastMissed = Math.max(entry.lastMissed, paper.timestamp);
      } else {
        entry.score -= weight * 0.5;
      }
      byKey.set(key, entry);
    }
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
