/**
 * Streaks, XP and milestone badges. A day counts toward the streak when the
 * student completes a study session that day (a practice paper, a mock test
 * or a revision set), so the reward follows real study, not app opens.
 * Scheduled sessions done on time and revision sets earn extra XP and their
 * own badges, which closes the loop: timetable -> alarm -> session -> reward.
 *
 * Streak freeze: every 7-day milestone earns one (at most 2). Coming back
 * after missing a single day spends one to keep the streak alive.
 */
import { loadGame, saveGame } from './store';
import { dayKey } from './mistakes';

export type SessionKind = 'practice' | 'mock' | 'revision';

export interface GameTotals {
  sessions: number;
  practice: number;
  mock: number;
  revision: number;
  /** Sessions started from a reminder or within an hour of a timetable slot. */
  scheduled: number;
  questions: number;
  correct: number;
  mastered: number;
  perfect: number;
}

export interface GameState {
  /** Local days (YYYY-MM-DD) with a completed session, ascending, latest 400. */
  activeDays: string[];
  /** Missed days covered by a streak freeze. */
  frozenDays: string[];
  freezes: number;
  currentStreak: number;
  longestStreak: number;
  xp: number;
  totals: GameTotals;
  /** Badge id -> time earned. */
  badges: Record<string, number>;
  updatedAt: number;
}

export interface BadgeDef {
  id: string;
  title: string;
  description: string;
  emoji: string;
  /** Progress toward the badge, 0..1. */
  progress: (g: GameState) => number;
}

const ratio = (value: number, goal: number) => Math.max(0, Math.min(1, value / goal));

const streakBadge = (n: number, title: string, emoji: string): BadgeDef => ({
  id: `streak-${n}`, title, emoji, description: `Study ${n} days in a row`, progress: g => ratio(g.longestStreak, n),
});
const countBadge = (id: string, key: keyof GameTotals, n: number, title: string, emoji: string, description: string): BadgeDef => ({
  id, title, emoji, description, progress: g => ratio(g.totals[key], n),
});

export const BADGES: BadgeDef[] = [
  countBadge('first-session', 'sessions', 1, 'First Steps', '🌱', 'Complete your first study session'),
  streakBadge(3, 'Warming Up', '🔥'),
  streakBadge(7, 'One-Week Streak', '📅'),
  streakBadge(14, 'Fortnight Focus', '💪'),
  streakBadge(30, 'Monthly Master', '🏅'),
  streakBadge(100, 'Century Streak', '💯'),
  countBadge('revision-1', 'revision', 1, 'Back to Basics', '🔁', 'Finish your first revision set'),
  countBadge('revision-10', 'revision', 10, 'Revision Regular', '📚', 'Finish 10 revision sets'),
  countBadge('revision-50', 'revision', 50, 'Memory Builder', '🧠', 'Finish 50 revision sets'),
  countBadge('mastered-10', 'mastered', 10, 'Mistake Fixer', '🛠️', 'Master 10 past mistakes'),
  countBadge('mastered-50', 'mastered', 50, 'Weakness Crusher', '⚔️', 'Master 50 past mistakes'),
  countBadge('mastered-200', 'mastered', 200, 'No Weak Spots', '🛡️', 'Master 200 past mistakes'),
  countBadge('on-time-1', 'scheduled', 1, 'Right on Time', '⏰', 'Do a scheduled session on time'),
  countBadge('on-time-10', 'scheduled', 10, 'Habit Former', '🗓️', 'Do 10 scheduled sessions on time'),
  countBadge('on-time-30', 'scheduled', 30, 'Clockwork', '⌚', 'Do 30 scheduled sessions on time'),
  countBadge('questions-100', 'questions', 100, 'Century', '✏️', 'Answer 100 questions'),
  countBadge('questions-500', 'questions', 500, 'Question Machine', '⚙️', 'Answer 500 questions'),
  countBadge('questions-2000', 'questions', 2000, 'Exam Ready', '🎯', 'Answer 2,000 questions'),
  countBadge('mock-5', 'mock', 5, 'Test Taker', '📝', 'Finish 5 full mock tests'),
  countBadge('perfect', 'perfect', 1, 'Flawless', '🏆', 'Score 100% on a paper of 10+ questions'),
];

export const emptyGame = (): GameState => ({
  activeDays: [], frozenDays: [], freezes: 0, currentStreak: 0, longestStreak: 0, xp: 0,
  totals: { sessions: 0, practice: 0, mock: 0, revision: 0, scheduled: 0, questions: 0, correct: 0, mastered: 0, perfect: 0 },
  badges: {}, updatedAt: 0,
});

export const getGame = (): GameState => {
  const g = loadGame();
  if (!g) return emptyGame();
  const base = emptyGame();
  return { ...base, ...g, totals: { ...base.totals, ...(g.totals || {}) }, badges: { ...(g.badges || {}) } };
};

const shiftDay = (key: string, days: number): string => {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + days, 12).getTime());
};

/** Streak ending today (or yesterday, when today has no session yet), and the longest run. */
export function computeStreaks(activeDays: string[], frozenDays: string[], now = Date.now()): { current: number; longest: number } {
  const days = new Set([...activeDays, ...frozenDays]);
  const sorted = [...days].sort();
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    run = prev && shiftDay(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  const today = dayKey(now);
  let cursor = days.has(today) ? today : shiftDay(today, -1);
  let current = 0;
  while (days.has(cursor)) { current++; cursor = shiftDay(cursor, -1); }
  return { current, longest };
}

export const levelOf = (xp: number) => {
  const level = Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;
  const floor = 50 * (level - 1) ** 2;
  const next = 50 * level ** 2;
  return { level, into: xp - floor, span: next - floor };
};

export interface SessionInput {
  kind: SessionKind;
  questions: number;
  correct: number;
  scheduled?: boolean;
  /** Mistakes retired as mastered in this session (revision). */
  mastered?: number;
  at?: number;
}

export interface SessionReward {
  game: GameState;
  xp: number;
  newBadges: BadgeDef[];
  streak: number;
  /** True when this session added today to the streak. */
  streakExtended: boolean;
  freezeUsed: boolean;
}

export function recordSession(input: SessionInput): SessionReward {
  const now = input.at ?? Date.now();
  const before = getGame();
  const g: GameState = { ...before, totals: { ...before.totals }, badges: { ...before.badges } };
  const today = dayKey(now);
  const hadToday = g.activeDays.includes(today);
  let freezeUsed = false;

  if (!hadToday) {
    // Missed exactly yesterday after a streak: spend a freeze to bridge it.
    const yesterday = shiftDay(today, -1);
    const dayBefore = shiftDay(today, -2);
    const days = new Set([...g.activeDays, ...g.frozenDays]);
    if (!days.has(yesterday) && days.has(dayBefore) && g.freezes > 0) {
      g.frozenDays = [...g.frozenDays, yesterday].slice(-60);
      g.freezes -= 1;
      freezeUsed = true;
    }
    g.activeDays = [...g.activeDays, today].sort().slice(-400);
  }
  const { current, longest } = computeStreaks(g.activeDays, g.frozenDays, now);
  // A freeze for every 7-day milestone reached, at most two in hand.
  if (!hadToday && current > 0 && current % 7 === 0) g.freezes = Math.min(2, g.freezes + 1);
  g.currentStreak = current;
  g.longestStreak = Math.max(longest, g.longestStreak);

  const t = g.totals;
  t.sessions += 1;
  t[input.kind] += 1;
  t.questions += input.questions;
  t.correct += input.correct;
  t.mastered += input.mastered || 0;
  if (input.scheduled) t.scheduled += 1;
  if (input.questions >= 10 && input.correct === input.questions) t.perfect += 1;

  let xp = input.correct + (input.kind === 'mock' ? 25 : input.kind === 'revision' ? 15 : 10);
  xp += (input.mastered || 0) * 2;
  if (input.scheduled) xp += 10;
  if (!hadToday && current > 1) xp += Math.min(20, current); // streak bonus
  g.xp += xp;

  const newBadges = BADGES.filter(b => !g.badges[b.id] && b.progress(g) >= 1);
  newBadges.forEach(b => { g.badges[b.id] = now; });
  g.updatedAt = now;
  saveGame(g);
  return { game: g, xp, newBadges, streak: current, streakExtended: !hadToday, freezeUsed };
}

/** Today's state for display: a streak whose last day was before yesterday shows as 0. */
export function liveStreak(g: GameState, now = Date.now()): number {
  return computeStreaks(g.activeDays, g.frozenDays, now).current;
}

/** Merge two copies (this device and the cloud) without losing progress on either. */
export function mergeGame(a: GameState, b: GameState, now = Date.now()): GameState {
  const newer = a.updatedAt >= b.updatedAt ? a : b;
  const activeDays = [...new Set([...a.activeDays, ...b.activeDays])].sort().slice(-400);
  const frozenDays = [...new Set([...a.frozenDays, ...b.frozenDays])].sort().slice(-60);
  const totals = { ...emptyGame().totals };
  (Object.keys(totals) as (keyof GameTotals)[]).forEach(k => { totals[k] = Math.max(a.totals?.[k] || 0, b.totals?.[k] || 0); });
  const badges: Record<string, number> = { ...b.badges };
  Object.entries(a.badges || {}).forEach(([id, at]) => { badges[id] = badges[id] ? Math.min(badges[id], at) : at; });
  const { current, longest } = computeStreaks(activeDays, frozenDays, now);
  return {
    activeDays, frozenDays, totals, badges,
    freezes: newer.freezes,
    xp: Math.max(a.xp, b.xp),
    currentStreak: current,
    longestStreak: Math.max(longest, a.longestStreak, b.longestStreak),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}
