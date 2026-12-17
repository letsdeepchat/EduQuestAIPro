/**
 * The Mistake Repository: every wrong answer and every skipped question the
 * student opened, logged automatically when a paper is submitted, with the
 * question, its solution and spaced-repetition state. From it come the
 * pattern analysis (persistent weaknesses) and the daily and weekly revision
 * sets.
 */
import type { Question } from '../../types';
import type { LocalExamPaper } from '../localHistory';
import { hashId, loadMistakes, saveMistakes, loadSettings } from './store';
import { Grade, SrsState, isDue, isMastered, newSrs, overdueDays, review, startOfDay } from './srs';

export interface MistakeItem {
  id: string;
  question: Question;
  examType: string;
  section?: string;
  concept: string;
  firstMissedAt: number;
  lastMissedAt: number;
  /** Wrong answers (in papers and revisions). */
  wrongCount: number;
  /** Seen but left unanswered. */
  skipCount: number;
  /** The option the student last chose (null when skipped). */
  lastAnswer: number | null;
  /** Papers in which it was missed (latest 10). */
  sessions: string[];
  /** Local days (YYYY-MM-DD) on which it was missed (latest 10). */
  days: string[];
  srs: SrsState;
  status: 'learning' | 'mastered';
  updatedAt: number;
  deleted?: boolean;
  /** Its course was deleted: kept (and synced) but out of revision and weak spots until the course is added again. */
  archived?: boolean;
}

const norm = (s?: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

export const dayKey = (t: number): string => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Same question in another paper (same text and options) maps to the same item. */
export const mistakeId = (q: Question): string =>
  'mq' + hashId(norm(q.text || q.question) + '|' + (q.options || []).map(norm).join('|'));

export const conceptOf = (q: Question, paper?: Pick<LocalExamPaper, 'mode' | 'topicName' | 'section'>): string =>
  (q.concept || q.category || (paper?.mode === 'practice' ? paper.topicName : '') || q.section || paper?.section || 'General').trim();

/** Question as stored: no generated images (data URLs are large and can be redrawn). */
const slim = (q: Question): Question => {
  const { imageUrl, ...rest } = q;
  return imageUrl && !imageUrl.startsWith('data:') ? { ...rest, imageUrl } : rest;
};

const pushLatest = (list: string[], value: string, max = 10) =>
  list.includes(value) ? list : [...list, value].slice(-max);

export interface LogResult {
  added: number;
  lapsed: number;
  reviewed: number;
}

/**
 * Logs the mistakes of a submitted paper. A wrong answer, or a skipped
 * question the student opened, becomes (or lapses) an item. A correct answer
 * to a question already in the repository counts as a review.
 */
export function logPaperMistakes(paper: LocalExamPaper, now = Date.now()): LogResult {
  const all = loadMistakes();
  const persistent = persistentConceptKeys(Object.values(all));
  const seen = paper.seen ? new Set(paper.seen) : null;
  const marked = new Set(paper.marked || []);
  const changed: MistakeItem[] = [];
  const result: LogResult = { added: 0, lapsed: 0, reviewed: 0 };
  const today = dayKey(now);

  paper.questions.forEach((q, i) => {
    if (!q || !Array.isArray(q.options)) return;
    const answer = paper.userAnswers[i];
    const skipped = answer === null || answer === undefined;
    if (skipped && seen && !seen.has(q.id)) return; // never opened: says nothing
    const wrong = skipped || answer !== q.correctAnswer;
    const id = mistakeId(q);
    const existing = all[id] && !all[id].deleted ? all[id] : undefined;
    const concept = conceptOf(q, paper);
    const section = q.section || paper.section;
    const isPersistent = persistent.has(conceptKey(section, concept));

    if (wrong) {
      if (existing) {
        result.lapsed++;
        changed.push({
          ...existing,
          question: slim(q),
          lastMissedAt: now,
          wrongCount: existing.wrongCount + (skipped ? 0 : 1),
          skipCount: existing.skipCount + (skipped ? 1 : 0),
          lastAnswer: skipped ? null : answer!,
          sessions: pushLatest(existing.sessions, paper.id),
          days: pushLatest(existing.days, today),
          srs: review(existing.srs, 'again', now),
          status: 'learning',
          updatedAt: now,
        });
      } else {
        result.added++;
        changed.push({
          id, question: slim(q), examType: paper.examType, section, concept,
          firstMissedAt: now, lastMissedAt: now,
          wrongCount: skipped ? 0 : 1, skipCount: skipped ? 1 : 0,
          lastAnswer: skipped ? null : answer!,
          sessions: [paper.id], days: [today],
          srs: newSrs(now), status: 'learning', updatedAt: now,
        });
      }
    } else if (existing && existing.status === 'learning' && existing.srs.due <= startOfDay(now) + 86400000) {
      // Answered right again in a paper, on or just before its due day: a review.
      result.reviewed++;
      changed.push(applyGrade(existing, marked.has(q.id) ? 'hard' : 'good', now, isPersistent));
    }
  });

  saveMistakes(changed);
  return result;
}

function applyGrade(item: MistakeItem, grade: Grade, now: number, persistentWeakness: boolean): MistakeItem {
  const srs = review(item.srs, grade, now, { persistentWeakness });
  const missed = grade === 'again';
  return {
    ...item,
    srs,
    status: !missed && isMastered(srs) ? 'mastered' : 'learning',
    wrongCount: item.wrongCount + (missed ? 1 : 0),
    lastMissedAt: missed ? now : item.lastMissedAt,
    days: missed ? pushLatest(item.days, dayKey(now)) : item.days,
    updatedAt: now,
  };
}

export interface RevisionOutcome {
  reviewed: number;
  correct: number;
  mastered: number;
  /** Earliest next due day among the reviewed items. */
  nextDue?: number;
}

/** Grades a finished revision set: wrong or skipped = again, right but marked = hard, right = good. */
export function gradeRevision(
  questions: Question[], answers: (number | null)[], marked: string[] = [], now = Date.now(),
): RevisionOutcome {
  const all = loadMistakes();
  const persistent = persistentConceptKeys(Object.values(all));
  const unsure = new Set(marked);
  const changed: MistakeItem[] = [];
  const out: RevisionOutcome = { reviewed: 0, correct: 0, mastered: 0 };
  questions.forEach((q, i) => {
    const item = all[(q as any).mistakeId || mistakeId(q)];
    if (!item || item.deleted) return;
    const answer = answers[i];
    const right = answer !== null && answer !== undefined && answer === q.correctAnswer;
    const grade: Grade = !right ? 'again' : unsure.has(q.id) ? 'hard' : 'good';
    const next = applyGrade(item, grade, now, persistent.has(conceptKey(item.section, item.concept)));
    if (!right) next.lastAnswer = answer ?? null;
    out.reviewed++;
    if (right) out.correct++;
    if (next.status === 'mastered' && item.status !== 'mastered') out.mastered++;
    out.nextDue = out.nextDue === undefined ? next.srs.due : Math.min(out.nextDue, next.srs.due);
    changed.push(next);
  });
  saveMistakes(changed);
  return out;
}

export function deleteMistake(id: string, now = Date.now()): void {
  const item = loadMistakes()[id];
  if (item) saveMistakes([{ ...item, deleted: true, updatedAt: now }]);
}

// ------------------------------------------------------------------ analysis

const conceptKey = (section: string | undefined, concept: string) => `${norm(section)}|${norm(concept)}`;

export interface WeaknessPattern {
  concept: string;
  section?: string;
  /** Items still being learned. */
  active: number;
  mastered: number;
  misses: number;
  lapses: number;
  /** Distinct papers and days with a miss. */
  sessions: number;
  days: number;
  lastMissedAt: number;
  /** Missed in two or more papers on two or more days, still not mastered. */
  persistent: boolean;
  /** Misses in the last 14 days minus the 14 before. */
  trend: 'rising' | 'steady' | 'improving';
  severity: number;
}

const DAY = 86400000;

export function analyzePatterns(items: MistakeItem[], now = Date.now()): WeaknessPattern[] {
  const groups = new Map<string, MistakeItem[]>();
  for (const m of items) {
    if (m.deleted || m.archived) continue;
    const key = conceptKey(m.section, m.concept);
    groups.set(key, [...(groups.get(key) || []), m]);
  }
  const out: WeaknessPattern[] = [];
  for (const list of groups.values()) {
    const sessions = new Set(list.flatMap(m => m.sessions));
    const days = new Set(list.flatMap(m => m.days));
    const active = list.filter(m => m.status === 'learning').length;
    const misses = list.reduce((n, m) => n + m.wrongCount + m.skipCount, 0);
    const lapses = list.reduce((n, m) => n + m.srs.lapses, 0);
    const lastMissedAt = Math.max(...list.map(m => m.lastMissedAt));
    const dayTimes = [...days].map(d => new Date(d + 'T12:00:00').getTime());
    const recent = dayTimes.filter(t => now - t <= 14 * DAY).length;
    const before = dayTimes.filter(t => now - t > 14 * DAY && now - t <= 28 * DAY).length;
    const recency = Math.pow(0.5, (now - lastMissedAt) / (14 * DAY));
    out.push({
      concept: list[0].concept,
      section: list[0].section,
      active,
      mastered: list.length - active,
      misses,
      lapses,
      sessions: sessions.size,
      days: days.size,
      lastMissedAt,
      persistent: active > 0 && sessions.size >= 2 && days.size >= 2,
      trend: recent > before ? 'rising' : recent < before ? 'improving' : 'steady',
      severity: Math.round((misses + lapses * 1.5 + active) * (0.4 + 0.6 * recency) * 10) / 10,
    });
  }
  return out.sort((a, b) => Number(b.persistent) - Number(a.persistent) || b.severity - a.severity);
}

function persistentConceptKeys(items: MistakeItem[]): Set<string> {
  return new Set(analyzePatterns(items).filter(p => p.persistent).map(p => conceptKey(p.section, p.concept)));
}

// ------------------------------------------------------------------ revision sets

export interface RevisionSet {
  kind: 'daily' | 'weekly';
  items: MistakeItem[];
  /** Due today or earlier, before any top-up. */
  dueCount: number;
}

/** Round-robin across concepts so one weak concept doesn't fill the whole set. */
function interleave(items: MistakeItem[]): MistakeItem[] {
  const byConcept = new Map<string, MistakeItem[]>();
  items.forEach(m => {
    const k = conceptKey(m.section, m.concept);
    byConcept.set(k, [...(byConcept.get(k) || []), m]);
  });
  const queues = [...byConcept.values()];
  const out: MistakeItem[] = [];
  while (queues.some(q => q.length)) queues.forEach(q => { const m = q.shift(); if (m) out.push(m); });
  return out;
}

export function buildRevisionSet(
  kind: 'daily' | 'weekly',
  opts: { examType?: string; size?: number; now?: number; items?: MistakeItem[] } = {},
): RevisionSet {
  const now = opts.now ?? Date.now();
  const size = opts.size ?? (kind === 'daily' ? loadSettings().revisionSetSize : 30);
  const all = (opts.items ?? Object.values(loadMistakes()))
    .filter(m => !m.deleted && !m.archived && m.status === 'learning')
    .filter(m => !opts.examType || norm(m.examType) === norm(opts.examType));
  const patterns = analyzePatterns(all, now);
  const persistent = new Set(patterns.filter(p => p.persistent).map(p => conceptKey(p.section, p.concept)));
  const severity = new Map(patterns.map(p => [conceptKey(p.section, p.concept), p.severity]));
  const priority = (m: MistakeItem) =>
    overdueDays(m.srs, now) + m.srs.lapses * 2 + (persistent.has(conceptKey(m.section, m.concept)) ? 3 : 0) + (3 - Math.min(3, m.srs.ease - 1.3) );

  const due = all.filter(m => isDue(m.srs, now)).sort((a, b) => priority(b) - priority(a));
  let picked: MistakeItem[];
  if (kind === 'daily') {
    picked = due.slice(0, size);
    if (picked.length < Math.min(5, size)) {
      // A light day: top up with persistent-weakness items not reviewed for 3+ days.
      const extra = all
        .filter(m => !picked.includes(m) && persistent.has(conceptKey(m.section, m.concept)))
        .filter(m => now - (m.srs.lastReviewedAt || m.lastMissedAt) >= 3 * DAY)
        .sort((a, b) => priority(b) - priority(a));
      picked = [...picked, ...extra].slice(0, Math.min(5, size));
    }
  } else {
    // Weekly: everything missed in the last 7 days plus the worst concepts' open items.
    const week = all.filter(m => now - m.lastMissedAt <= 7 * DAY);
    const worst = all.filter(m => (severity.get(conceptKey(m.section, m.concept)) || 0) > 0)
      .sort((a, b) => (severity.get(conceptKey(b.section, b.concept)) || 0) - (severity.get(conceptKey(a.section, a.concept)) || 0));
    const seen = new Set<string>();
    picked = [...due, ...week, ...worst].filter(m => (seen.has(m.id) ? false : (seen.add(m.id), true))).slice(0, size);
  }
  return { kind, items: interleave(picked), dueCount: due.length };
}

/** The questions of a revision set, ready for the exam screen (each knows its item). */
export const revisionQuestions = (set: RevisionSet): Question[] =>
  set.items.map((m, i) => ({ ...m.question, id: `rev-${i}-${m.id}`, mistakeId: m.id, revision: true } as Question));

export const dueCount = (examType?: string, now = Date.now()): number =>
  Object.values(loadMistakes()).filter(m => !m.deleted && !m.archived && m.status === 'learning' && isDue(m.srs, now)
    && (!examType || norm(m.examType) === norm(examType))).length;
