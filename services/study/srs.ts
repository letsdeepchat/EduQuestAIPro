/**
 * Adaptive spaced repetition (an SM-2 variant tuned for MCQ revision).
 *
 * Each mistake carries its own ease factor. A wrong or skipped answer is a
 * lapse: the item comes back tomorrow and its ease drops, so items that keep
 * failing come back more often. A correct answer the student marked as unsure
 * grows the interval slowly; a confident correct answer grows it by the ease.
 * Items in a concept the student keeps getting wrong (a persistent weakness)
 * are scheduled 30% sooner. Three correct reviews in a row with an interval of
 * three weeks or more retire the item as mastered.
 *
 * Due dates are whole local days (start of day), so "due today" is stable
 * all day and a review at 23:00 does not push the next one past breakfast.
 */
export type Grade = 'again' | 'hard' | 'good';

export interface SrsState {
  ease: number;
  /** Days until the next review. */
  interval: number;
  /** Correct reviews in a row. */
  reps: number;
  lapses: number;
  /** Start of the local day the item is due (ms). */
  due: number;
  lastReviewedAt?: number;
}

export const MIN_EASE = 1.3;
export const START_EASE = 2.5;
export const MASTERY_INTERVAL = 21;
export const MASTERY_REPS = 3;
const DAY = 86400000;

export const startOfDay = (t: number): number => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export const addDays = (dayStart: number, days: number): number => {
  const d = new Date(dayStart);
  d.setDate(d.getDate() + days);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** A fresh item, first seen as a mistake now: due tomorrow. */
export const newSrs = (now: number): SrsState => ({
  ease: START_EASE, interval: 1, reps: 0, lapses: 0, due: addDays(startOfDay(now), 1),
});

export function review(state: SrsState, grade: Grade, now: number, opts: { persistentWeakness?: boolean } = {}): SrsState {
  let { ease, interval, reps, lapses } = state;
  if (grade === 'again') {
    lapses += 1;
    reps = 0;
    ease = Math.max(MIN_EASE, ease - 0.2);
    interval = 1;
  } else if (grade === 'hard') {
    reps += 1;
    ease = Math.max(MIN_EASE, ease - 0.15);
    interval = Math.max(1, Math.round(Math.max(1, interval) * 1.2));
  } else {
    reps += 1;
    if (reps === 1) interval = 2;
    else if (reps === 2) interval = 6;
    else interval = Math.max(interval + 1, Math.round(interval * ease));
  }
  if (opts.persistentWeakness && grade !== 'again') interval = Math.max(1, Math.round(interval * 0.7));
  interval = Math.min(interval, 180);
  return { ease: Math.round(ease * 100) / 100, interval, reps, lapses, due: addDays(startOfDay(now), interval), lastReviewedAt: now };
}

export const isMastered = (s: SrsState): boolean => s.reps >= MASTERY_REPS && s.interval >= MASTERY_INTERVAL;

/** Whole days an item is overdue (0 when due today or later). */
export const overdueDays = (s: SrsState, now: number): number =>
  Math.max(0, Math.floor((startOfDay(now) - s.due) / DAY));

export const isDue = (s: SrsState, now: number): boolean => s.due <= startOfDay(now);
