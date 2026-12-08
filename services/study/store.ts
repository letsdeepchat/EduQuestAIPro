/**
 * Local-first store for the study features: the mistake repository, the
 * timetable, streaks and badges. Everything is read from and written to the
 * device first (instant UI, works offline, alarms never wait on the network);
 * every write also marks what changed so the sync engine can push only that,
 * in one batched commit.
 *
 * Small JSON documents in localStorage, one key per collection. Sizes are
 * capped (see MAX_MISTAKES) so the whole store stays well under 2 MB.
 */
import type { MistakeItem } from './mistakes';
import type { StudySlot } from './timetable';
import type { GameState } from './gamification';
import type { PlanTask } from './tasks';

export const KEYS = {
  mistakes: 'eq_mistakes_v1',
  slots: 'eq_slots_v1',
  game: 'eq_game_v1',
  settings: 'eq_study_settings_v1',
  tasks: 'eq_tasks_v1',
  dirty: 'eq_sync_dirty_v1',
} as const;

/** Mistakes are pushed in this many documents, by a hash of their id. */
export const MISTAKE_BUCKETS = 16;
export const MAX_MISTAKES = 400;

export interface StudySettings {
  snoozeMinutes: number;
  /** Daily target for the revision set. */
  revisionSetSize: number;
  /** App colour theme. */
  theme: 'system' | 'light' | 'dark';
  /** Name shown on the profile and the header. */
  displayName: string;
  /** Profile picture: an emoji, or '' for the name's first letter. */
  avatar: string;
  /** Timetable alarm sound: a built-in tone or 'custom' (a file picked on this device). */
  alarmTone: string;
  /** How long the alarm rings, in seconds (10 to 15). */
  ringSeconds: number;
  updatedAt: number;
}

export const DEFAULT_SETTINGS: StudySettings = { snoozeMinutes: 10, revisionSetSize: 15, theme: 'system', displayName: '', avatar: '', alarmTone: 'classic', ringSeconds: 15, updatedAt: 0 };

// ------------------------------------------------------------------ helpers

const memory: Record<string, string> = {};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = (typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null) ?? memory[key] ?? null;
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  const raw = JSON.stringify(value);
  memory[key] = raw;
  try { localStorage.setItem(key, raw); } catch { /* quota or blocked: memory copy still serves this session */ }
}

/** Stable 32-bit FNV-1a hash, as a base-36 string. */
export function hashId(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export const bucketOf = (id: string): number => parseInt(hashId(id), 36) % MISTAKE_BUCKETS;

// ------------------------------------------------------------------ change feed

type Listener = () => void;
const listeners = new Set<Listener>();
let version = 0;

/** Subscribe to any change in the study store (for React's useSyncExternalStore). */
export function subscribeStudy(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const studyVersion = () => version;
const emit = () => { version++; listeners.forEach(fn => { try { fn(); } catch { /* listener error */ } }); };

// ------------------------------------------------------------------ dirty set

/**
 * What changed since the last successful push:
 *   'state'      the small profile document (slots, streaks, badges, settings, progress)
 *   'm:<n>'      mistake bucket n
 *   'p:<id>'     one exam paper
 */
export function markDirty(...keys: string[]): void {
  const set = new Set(read<string[]>(KEYS.dirty, []));
  keys.forEach(k => set.add(k));
  write(KEYS.dirty, [...set]);
}
export const getDirty = (): string[] => read<string[]>(KEYS.dirty, []);
export function clearDirty(pushed: string[]): void {
  const done = new Set(pushed);
  write(KEYS.dirty, getDirty().filter(k => !done.has(k)));
}

// ------------------------------------------------------------------ mistakes

export const loadMistakes = (): Record<string, MistakeItem> => read(KEYS.mistakes, {} as Record<string, MistakeItem>);

/** Saves the given items (by id) and marks their buckets for sync. */
export function saveMistakes(items: MistakeItem[], opts: { fromSync?: boolean } = {}): void {
  if (items.length === 0) return;
  const all = loadMistakes();
  items.forEach(m => { all[m.id] = m; });
  write(KEYS.mistakes, pruneMistakes(all));
  if (!opts.fromSync) markDirty(...new Set(items.map(m => `m:${bucketOf(m.id)}`)));
  emit();
}

export function replaceMistakes(all: Record<string, MistakeItem>): void {
  write(KEYS.mistakes, pruneMistakes(all));
  emit();
}

/**
 * Keeps the repository bounded: tombstones and mastered items older than 60
 * days go first, then the oldest mastered, then the least recently missed.
 */
function pruneMistakes(all: Record<string, MistakeItem>): Record<string, MistakeItem> {
  const now = Date.now();
  const DAY = 86400000;
  const entries = Object.values(all).filter(m =>
    !(m.deleted && now - m.updatedAt > 30 * DAY) &&
    !(m.status === 'mastered' && now - m.updatedAt > 60 * DAY));
  if (entries.length <= MAX_MISTAKES) return Object.fromEntries(entries.map(m => [m.id, m]));
  const rank = (m: MistakeItem) => (m.deleted ? 0 : m.status === 'mastered' ? 1 : 2);
  entries.sort((a, b) => rank(b) - rank(a) || b.lastMissedAt - a.lastMissedAt);
  return Object.fromEntries(entries.slice(0, MAX_MISTAKES).map(m => [m.id, m]));
}

// ------------------------------------------------------------------ timetable

export const loadSlots = (): Record<string, StudySlot> => read(KEYS.slots, {} as Record<string, StudySlot>);

export function saveSlot(slot: StudySlot, opts: { fromSync?: boolean } = {}): void {
  const all = loadSlots();
  all[slot.id] = slot;
  write(KEYS.slots, all);
  if (!opts.fromSync) markDirty('state');
  emit();
}

export function replaceSlots(all: Record<string, StudySlot>): void {
  write(KEYS.slots, all);
  emit();
}

// ------------------------------------------------------------------ plan tasks

export const loadTasks = (): Record<string, PlanTask> => read(KEYS.tasks, {} as Record<string, PlanTask>);

/** Keeps 60 days of ticks and custom tasks (tombstones 30 days). */
function pruneTasks(all: Record<string, PlanTask>): Record<string, PlanTask> {
  const now = Date.now();
  const DAY = 86400000;
  return Object.fromEntries(Object.values(all)
    .filter(t => now - t.updatedAt < (t.deleted ? 30 : 60) * DAY)
    .map(t => [t.id, t]));
}

export function saveTask(task: PlanTask, opts: { fromSync?: boolean } = {}): void {
  const all = loadTasks();
  all[task.id] = task;
  write(KEYS.tasks, pruneTasks(all));
  if (!opts.fromSync) markDirty('state');
  emit();
}

export function replaceTasks(all: Record<string, PlanTask>): void {
  write(KEYS.tasks, pruneTasks(all));
  emit();
}

// ------------------------------------------------------------------ gamification

export const loadGame = (): GameState | null => read<GameState | null>(KEYS.game, null);

export function saveGame(game: GameState, opts: { fromSync?: boolean } = {}): void {
  write(KEYS.game, game);
  if (!opts.fromSync) markDirty('state');
  emit();
}

// ------------------------------------------------------------------ settings

export const loadSettings = (): StudySettings => ({ ...DEFAULT_SETTINGS, ...read<Partial<StudySettings>>(KEYS.settings, {}) });

export function saveSettings(patch: Partial<StudySettings>, opts: { fromSync?: boolean } = {}): StudySettings {
  const next = { ...loadSettings(), ...patch, updatedAt: opts.fromSync ? (patch.updatedAt ?? Date.now()) : Date.now() };
  write(KEYS.settings, next);
  if (!opts.fromSync) markDirty('state');
  emit();
  return next;
}

/**
 * Forgets the study data of the account that was signed in (another account
 * is signing in on this device). Device preferences (theme, alarm sound,
 * snooze) stay.
 */
export function clearAccountData(): void {
  const keep = loadSettings();
  [KEYS.mistakes, KEYS.slots, KEYS.game, KEYS.tasks, KEYS.dirty].forEach(k => { delete memory[k]; try { localStorage.removeItem(k); } catch { /* */ } });
  write(KEYS.settings, { ...DEFAULT_SETTINGS, theme: keep.theme, alarmTone: keep.alarmTone, ringSeconds: keep.ringSeconds, snoozeMinutes: keep.snoozeMinutes, updatedAt: 0 });
  emit();
}

/** For tests. */
export function resetStudyStoreForTests(): void {
  Object.values(KEYS).forEach(k => { delete memory[k]; try { localStorage.removeItem(k); } catch { /* */ } });
  emit();
}
