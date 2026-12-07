import { beforeEach, describe, expect, it } from 'vitest';
import type { Question } from '../../types';
import type { LocalExamPaper } from '../localHistory';
import { getDirty, loadMistakes, resetStudyStoreForTests } from './store';
import { addDays, isMastered, newSrs, review, startOfDay } from './srs';
import { analyzePatterns, buildRevisionSet, gradeRevision, logPaperMistakes, mistakeId, revisionQuestions } from './mistakes';
import { describeRepeat, matchScheduledSlot, nextOccurrence, StudySlot, upcoming } from './timetable';
import { computeStreaks, emptyGame, getGame, mergeGame, recordSession } from './gamification';

const DAY = 86400000;
const T0 = new Date(2026, 11, 7, 10, 0, 0).getTime(); // Mon 7 Dec 2026, 10:00 local

const q = (id: string, concept: string, section = 'Reasoning'): Question => ({
  id, text: `Question ${id}?`, options: ['a', 'b', 'c', 'd'], correctAnswer: 1,
  explanation: 'because', difficulty: 'Medium', concept, section,
});

const paper = (id: string, at: number, questions: Question[], answers: (number | null)[], extra: Partial<LocalExamPaper> = {}): LocalExamPaper => ({
  id, createdAt: new Date(at).toISOString(), timestamp: at, examType: 'SSC CGL', mode: 'mock',
  score: answers.filter((a, i) => a === questions[i].correctAnswer).length, total: questions.length, accuracy: 0,
  questions, userAnswers: answers, ...extra,
});

beforeEach(() => resetStudyStoreForTests());

describe('spaced repetition', () => {
  it('lapses come back tomorrow and lower the ease; good answers grow the interval', () => {
    let s = newSrs(T0);
    expect(s.due).toBe(addDays(startOfDay(T0), 1));
    s = review(s, 'good', T0 + DAY);
    expect(s.interval).toBe(2);
    s = review(s, 'good', T0 + 3 * DAY);
    expect(s.interval).toBe(6);
    s = review(s, 'good', T0 + 9 * DAY);
    expect(s.interval).toBe(15);
    const lapsed = review(s, 'again', T0 + 24 * DAY);
    expect(lapsed.interval).toBe(1);
    expect(lapsed.ease).toBeCloseTo(2.3);
    expect(lapsed.reps).toBe(0);
  });

  it('persistent weaknesses come back sooner, and mastery needs 3 reps and 21+ days', () => {
    const base = { ...newSrs(T0), reps: 2, interval: 10 };
    expect(review(base, 'good', T0, { persistentWeakness: true }).interval).toBeLessThan(review(base, 'good', T0).interval);
    expect(isMastered(review(base, 'good', T0))).toBe(true);
    expect(isMastered({ ...base, reps: 3, interval: 20 })).toBe(false);
  });
});

describe('mistake repository', () => {
  const qs = [q('1', 'Syllogism'), q('2', 'Syllogism'), q('3', 'Blood relations'), q('4', 'Coding')];

  it('logs wrong answers and opened-but-skipped questions, not unopened ones or right answers', () => {
    const p = paper('p1', T0, qs, [0, 1, null, null], { seen: ['1', '2', '3'] });
    const r = logPaperMistakes(p, T0);
    expect(r.added).toBe(2);
    const items = Object.values(loadMistakes());
    expect(items.map(m => m.question.id).sort()).toEqual(['1', '3']);
    expect(items.find(m => m.question.id === '3')!.skipCount).toBe(1);
    expect(getDirty().some(k => k.startsWith('m:'))).toBe(true);
  });

  it('the same question missed again lapses the same item; persistent after 2 papers on 2 days', () => {
    logPaperMistakes(paper('p1', T0, qs, [0, 1, 1, 1]), T0);
    const r = logPaperMistakes(paper('p2', T0 + 2 * DAY, qs, [0, 0, 1, 1]), T0 + 2 * DAY);
    expect(r.lapsed).toBe(1);
    expect(r.added).toBe(1);
    const item = loadMistakes()[mistakeId(qs[0])];
    expect(item.wrongCount).toBe(2);
    expect(item.srs.lapses).toBe(1);
    const syllogism = analyzePatterns(Object.values(loadMistakes()), T0 + 2 * DAY).find(p => p.concept === 'Syllogism')!;
    expect(syllogism.persistent).toBe(true);
    expect(syllogism.sessions).toBe(2);
  });

  it('builds a daily set of due items, grades it and retires mastered ones', () => {
    logPaperMistakes(paper('p1', T0, qs, [0, 0, 0, 0]), T0);
    expect(buildRevisionSet('daily', { now: T0 }).items).toHaveLength(0); // due tomorrow
    const day1 = T0 + DAY;
    const set = buildRevisionSet('daily', { now: day1, size: 10 });
    expect(set.items).toHaveLength(4);
    // Interleaved: the two Syllogism items are not back to back at the start.
    expect(set.items[0].concept).not.toBe(set.items[1].concept);
    const questions = revisionQuestions(set);
    const answers = questions.map((x, i) => (i === 0 ? 0 : x.correctAnswer));
    const out = gradeRevision(questions, answers, [], day1);
    expect(out).toMatchObject({ reviewed: 4, correct: 3, mastered: 0 });
    const still = buildRevisionSet('daily', { now: day1 + DAY });
    expect(still.items.map(m => m.id)).toEqual([questions[0].mistakeId]);

    // Three more correct reviews spaced out -> mastered.
    let now = day1;
    for (let i = 0; i < 6; i++) {
      now += 30 * DAY;
      const qq = revisionQuestions(buildRevisionSet('daily', { now, size: 10 }));
      if (!qq.length) break;
      gradeRevision(qq, qq.map(x => x.correctAnswer), [], now);
    }
    expect(Object.values(loadMistakes()).every(m => m.status === 'mastered')).toBe(true);
  });
});

describe('timetable', () => {
  const slot = (repeat: StudySlot['repeat'], time = '18:30'): StudySlot => ({
    id: 's1', topic: 'Logical Reasoning', mode: 'practice', time, repeat, durationMinutes: 20,
    enabled: true, createdAt: T0, updatedAt: T0,
  });

  it('daily: later today, else tomorrow', () => {
    expect(new Date(nextOccurrence(slot({ kind: 'daily' }), T0)!).getHours()).toBe(18);
    expect(new Date(nextOccurrence(slot({ kind: 'daily' }, '09:00'), T0)!).getDate()).toBe(8);
  });

  it('weekdays: skips to the next chosen day (Mon=1)', () => {
    const at = new Date(nextOccurrence(slot({ kind: 'weekdays', days: [3, 6] }), T0)!);
    expect(at.getDay()).toBe(3); // Wednesday
    expect(describeRepeat({ kind: 'weekdays', days: [1, 2, 3, 4, 5] })).toBe('Weekdays');
  });

  it('every N days from a start date', () => {
    const s = slot({ kind: 'interval', everyDays: 3, startDate: '2026-12-05' });
    const at = new Date(nextOccurrence(s, T0)!);
    expect(at.getDate()).toBe(8);
    expect(upcoming([s], T0, 3).map(u => new Date(u.at).getDate())).toEqual([8, 11, 14]);
  });

  it('a session within an hour of a slot counts as scheduled', () => {
    const s = slot({ kind: 'daily' });
    expect(matchScheduledSlot([s], new Date(2026, 11, 7, 18, 50).getTime())?.id).toBe('s1');
    expect(matchScheduledSlot([s], new Date(2026, 11, 7, 20, 0).getTime())).toBeUndefined();
  });
});

describe('streaks and badges', () => {
  it('counts consecutive study days and awards badges once', () => {
    let r = recordSession({ kind: 'practice', questions: 10, correct: 10, at: T0 });
    expect(r.streak).toBe(1);
    expect(r.newBadges.map(b => b.id)).toEqual(expect.arrayContaining(['first-session', 'perfect']));
    r = recordSession({ kind: 'practice', questions: 5, correct: 3, at: T0 + 1000 });
    expect(r.streakExtended).toBe(false);
    expect(r.newBadges).toHaveLength(0);
    r = recordSession({ kind: 'revision', questions: 5, correct: 5, scheduled: true, at: T0 + DAY });
    r = recordSession({ kind: 'mock', questions: 5, correct: 5, at: T0 + 2 * DAY });
    expect(r.streak).toBe(3);
    expect(getGame().badges['streak-3']).toBeDefined();
    expect(getGame().badges['on-time-1']).toBeDefined();
    expect(getGame().badges['revision-1']).toBeDefined();
  });

  it('a 7-day streak earns a freeze that bridges one missed day', () => {
    for (let d = 0; d < 7; d++) recordSession({ kind: 'practice', questions: 5, correct: 3, at: T0 + d * DAY });
    expect(getGame().freezes).toBe(1);
    const r = recordSession({ kind: 'practice', questions: 5, correct: 3, at: T0 + 8 * DAY }); // missed day 7
    expect(r.freezeUsed).toBe(true);
    expect(r.streak).toBe(9);
  });

  it('a broken streak restarts', () => {
    expect(computeStreaks(['2026-12-01', '2026-12-02'], [], T0).current).toBe(0);
    expect(computeStreaks(['2026-12-01', '2026-12-02'], [], T0).longest).toBe(2);
  });

  it('merging two devices keeps every day and badge', () => {
    const a = { ...emptyGame(), activeDays: ['2026-12-06'], badges: { x: 5 }, xp: 10, updatedAt: 1 };
    const b = { ...emptyGame(), activeDays: ['2026-12-07'], badges: { x: 3, y: 9 }, xp: 30, updatedAt: 2 };
    const m = mergeGame(a, b, T0);
    expect(m.activeDays).toEqual(['2026-12-06', '2026-12-07']);
    expect(m.currentStreak).toBe(2);
    expect(m.badges).toEqual({ x: 3, y: 9 });
    expect(m.xp).toBe(30);
  });
});
