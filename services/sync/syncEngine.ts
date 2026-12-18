/**
 * Local-first sync between this device and the student's cloud copy.
 *
 * The device is always the source the UI reads. Writes mark what changed
 * (services/study/store markDirty); the engine pushes only that, in one
 * batched commit, at most once a minute (debounced 20 s after the last
 * change, flushed when the app goes to the background). On start-up and on
 * sign-in it reads one small state document, then only the mistake buckets
 * and papers that changed elsewhere. After "Clear storage" the student signs
 * in again and everything comes back: profile, exam setup, history, mistakes,
 * timetable (alarms are re-armed), streaks and badges. AI keys never leave the
 * device.
 *
 * Free-tier budget (Firestore Spark: 50k reads, 20k writes a day): a typical
 * study day is about 5 reads and 15-20 writes per student, so roughly 1,000
 * daily students fit. A per-device daily cap (below) keeps a runaway client
 * from spending the shared quota.
 */
import { clearLocalPapers, getLocalPaper, listPaperSummaries, saveLocalPaper, type LocalExamPaper } from '../localHistory';
import { safeGetItem, safeSetItem } from '../storageService';
import {
  MISTAKE_BUCKETS, bucketOf, clearDirty, getDirty, loadMistakes, loadSettings, loadSlots, loadTasks, replaceTasks, clearAccountData, loadNotes, replaceNotes, type MemoryNote, loadCourses, replaceCourses, type Course,
  markDirty, replaceMistakes, replaceSlots, saveGame, saveSettings,
} from '../study/store';
import type { MistakeItem } from '../study/mistakes';
import type { StudySlot } from '../study/timetable';
import type { PlanTask } from '../study/tasks';
import { emptyGame, getGame, mergeGame } from '../study/gamification';
import type { AttemptRecord, TopicProgress } from '../../types';
import type { CloudUser, RemoteState, SyncBackend, SyncedPrefs } from './types';

export const LAST_PREFS_KEY = 'edu_quest_last_prefs';
const META_KEY = 'eq_sync_meta_v1';
const TOPIC_PROGRESS_KEY = 'topic_progress';
const ATTEMPTS_KEY = 'edu_quest_history';

export const BUDGET = {
  commitsPerDay: 60,
  writesPerDay: 400,
  readsPerDay: 300,
  minPushGapMs: 60_000,
  debounceMs: 20_000,
  /** Pull again when the app comes back after this long. */
  resumePullMs: 30 * 60_000,
  papersPerCommit: 10,
  papersPerRestore: 60,
};

interface SyncMeta {
  deviceId: string;
  uid?: string;
  /**
   * The account the data on this device belongs to. Kept after sign-out, so
   * a different account signing in later never receives this account's data.
   */
  boundUid?: string;
  /** Papers the cloud refused (too large or invalid); not retried. */
  rejected?: string[];
  lastPushAt: number;
  lastPullAt: number;
  /** Bucket revs this device has merged. */
  bucketRevs: Record<string, number>;
  usage: { day: string; reads: number; writes: number; commits: number };
}

export type SyncPhase = 'disabled' | 'signed-out' | 'idle' | 'syncing' | 'error' | 'over-budget';

export interface SyncStatus {
  phase: SyncPhase;
  user: CloudUser | null;
  lastSyncAt: number;
  pending: number;
  error?: string;
  /** Set right after a sign-in brought data back. */
  restored?: { papers: number; mistakes: number; slots: number };
  usage: SyncMeta['usage'];
  /** True once the backend reported whether someone is signed in (or there is no backend). */
  authReady?: boolean;
}

const today = () => new Date().toISOString().slice(0, 10);

function loadMeta(): SyncMeta {
  let meta: Partial<SyncMeta> = {};
  try { meta = JSON.parse(safeGetItem(META_KEY) || '{}'); } catch { /* fresh */ }
  const usage = meta.usage?.day === today() ? meta.usage : { day: today(), reads: 0, writes: 0, commits: 0 };
  return {
    deviceId: meta.deviceId || `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    uid: meta.uid,
    boundUid: meta.boundUid ?? meta.uid,
    rejected: meta.rejected || [],
    lastPushAt: meta.lastPushAt || 0,
    lastPullAt: meta.lastPullAt || 0,
    bucketRevs: meta.bucketRevs || {},
    usage,
  };
}
const saveMeta = (m: SyncMeta) => safeSetItem(META_KEY, JSON.stringify(m));

const readJson = <T>(key: string, fallback: T): T => {
  try { return JSON.parse(safeGetItem(key) || 'null') ?? fallback; } catch { return fallback; }
};

// ------------------------------------------------------------------ merges

const newerWins = <T extends { updatedAt: number }>(a: Record<string, T>, b: Record<string, T>): Record<string, T> => {
  const out: Record<string, T> = { ...a };
  Object.entries(b || {}).forEach(([id, item]) => {
    if (!out[id] || (item.updatedAt || 0) > (out[id].updatedAt || 0)) out[id] = item;
  });
  return out;
};

export function mergeTopicProgress(a: TopicProgress[], b: TopicProgress[]): TopicProgress[] {
  const by = new Map<string, TopicProgress>();
  [...a, ...b].forEach(p => {
    const cur = by.get(p.topicId);
    by.set(p.topicId, cur ? {
      topicId: p.topicId,
      masteryLevel: Math.max(cur.masteryLevel, p.masteryLevel),
      lastPracticed: Math.max(cur.lastPracticed, p.lastPracticed),
      attempts: Math.max(cur.attempts, p.attempts),
    } : p);
  });
  return [...by.values()];
}

export function mergeAttempts(a: AttemptRecord[], b: AttemptRecord[]): AttemptRecord[] {
  const by = new Map<string, AttemptRecord>();
  [...a, ...b].forEach(r => by.set(r.id, r));
  return [...by.values()].sort((x, y) => y.timestamp - x.timestamp).slice(0, 150);
}

const stable = (v: unknown) => JSON.stringify(v);

// ------------------------------------------------------------------ engine

export class SyncEngine {
  private status: SyncStatus;
  private listeners = new Set<(s: SyncStatus) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private unsubAuth: (() => void) | null = null;
  private onRestore: (() => void) | null = null;

  constructor(private backend: SyncBackend | null) {
    const meta = loadMeta();
    saveMeta(meta);
    this.status = {
      phase: backend ? 'signed-out' : 'disabled',
      user: null,
      authReady: !backend,
      lastSyncAt: Math.max(meta.lastPullAt, meta.lastPushAt),
      pending: getDirty().length,
      usage: meta.usage,
    };
  }

  get backendName() { return this.backend?.name || 'none'; }
  getStatus = () => this.status;

  subscribe(fn: (s: SyncStatus) => void): () => void {
    this.listeners.add(fn);
    fn(this.status);
    return () => { this.listeners.delete(fn); };
  }

  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, pending: getDirty().length, ...patch };
    this.listeners.forEach(fn => fn(this.status));
  }

  /** Starts listening for the signed-in user; `onRestore` runs after cloud data was merged in. */
  start(onRestore: () => void) {
    this.onRestore = onRestore;
    if (!this.backend || this.unsubAuth) return;
    this.backend.resumeGoogle().catch(() => {});
    this.unsubAuth = this.backend.onUser(user => {
      if (!user) { this.set({ phase: 'signed-out', user: null, authReady: true }); return; }
      this.bindAccount(user.uid)
        .catch(err => console.warn('Account switch failed', err))
        .then(() => {
          this.set({ phase: 'idle', user, authReady: true });
          return this.pull(true);
        })
        .catch(() => {});
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flush();
        else if (Date.now() - loadMeta().lastPullAt > BUDGET.resumePullMs) this.pull().catch(() => {});
      });
    }
  }

  /**
   * Binds the data on this device to one account (users/{uid}/... in the cloud).
   *  - Guest data (never signed in) is adopted by the first account: all of it is uploaded.
   *  - The same account again: nothing changes.
   *  - A different account: this device's copy of the previous account is cleared,
   *    then the new account's data is restored from the cloud.
   */
  private async bindAccount(uid: string) {
    const meta = loadMeta();
    if (meta.boundUid === uid) {
      meta.uid = uid;
      saveMeta(meta);
      return;
    }
    if (meta.boundUid) {
      clearAccountData();
      await clearLocalPapers();
      [TOPIC_PROGRESS_KEY, ATTEMPTS_KEY, LAST_PREFS_KEY].forEach(k => { try { localStorage.removeItem(k); } catch { /* */ } });
      meta.bucketRevs = {};
      meta.lastPullAt = 0;
      meta.rejected = [];
      this.onRestore?.();
    } else {
      markDirty('state', ...Array.from({ length: MISTAKE_BUCKETS }, (_, b) => `m:${b}`));
      (await listPaperSummaries()).slice(0, 200).forEach(p => markDirty(`p:${p.id}`));
    }
    meta.uid = uid;
    meta.boundUid = uid;
    saveMeta(meta);
  }

  stop() {
    this.unsubAuth?.();
    this.unsubAuth = null;
    if (this.timer) clearTimeout(this.timer);
  }

  // ---------------------------------------------------------------- account

  async signUp(email: string, password: string, name?: string) {
    if (!this.backend) throw new Error('Cloud sync is not set up in this build.');
    // bindAccount() uploads this device's data with the new account.
    return this.backend.signUp(email, password, name);
  }

  async signIn(email: string, password: string) {
    if (!this.backend) throw new Error('Cloud sync is not set up in this build.');
    markDirty('state');
    return this.backend.signIn(email, password);
  }

  async signInWithGoogle() {
    if (!this.backend) throw new Error('Cloud sync is not set up in this build.');
    markDirty('state');
    return this.backend.signInWithGoogle();
  }

  async updateDisplayName(name: string) {
    await this.backend?.updateDisplayName(name).catch(() => {});
    if (this.status.user) this.set({ user: { ...this.status.user, displayName: name } });
  }

  resetPassword(email: string) {
    if (!this.backend) throw new Error('Cloud sync is not set up in this build.');
    return this.backend.resetPassword(email);
  }

  async signOut() {
    await this.flush();
    await this.backend?.signOut();
    const meta = loadMeta();
    meta.uid = undefined; // boundUid stays: the data on this device is still that account's
    saveMeta(meta);
  }

  // ---------------------------------------------------------------- budget

  private spend(kind: 'reads' | 'writes' | 'commits', n: number): boolean {
    const meta = loadMeta();
    const cap = kind === 'reads' ? BUDGET.readsPerDay : kind === 'writes' ? BUDGET.writesPerDay : BUDGET.commitsPerDay;
    if (meta.usage[kind] + n > cap) {
      this.set({ phase: 'over-budget', usage: meta.usage });
      return false;
    }
    meta.usage[kind] += n;
    saveMeta(meta);
    this.status = { ...this.status, usage: meta.usage };
    return true;
  }

  // ---------------------------------------------------------------- push

  /** Call after any local change; pushes after a quiet period. */
  schedulePush(delay = BUDGET.debounceMs) {
    this.set({});
    if (!this.backend || !this.status.user) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.push().catch(() => {}); }, delay);
  }

  /** Push now if allowed (app going to the background, sign-out). */
  async flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.status.user && getDirty().length) await this.push(true).catch(() => {});
  }

  async push(force = false): Promise<void> {
    if (!this.backend || !this.status.user) return;
    if (this.running) { await this.running; }
    const dirty = getDirty();
    if (!dirty.length) return;
    const meta = loadMeta();
    const gap = Date.now() - meta.lastPushAt;
    if (!force && gap < BUDGET.minPushGapMs) { this.schedulePush(BUDGET.minPushGapMs - gap + 500); return; }
    this.running = this.doPush(dirty).finally(() => { this.running = null; });
    return this.running;
  }

  private async doPush(dirty: string[]) {
    const uid = this.status.user!.uid;
    const meta = loadMeta();
    const buckets = [...new Set(dirty.filter(k => k.startsWith('m:')).map(k => +k.slice(2)))];
    const paperIds = dirty.filter(k => k.startsWith('p:')).map(k => k.slice(2)).slice(0, BUDGET.papersPerCommit);
    const allMistakes = Object.values(loadMistakes());
    const bucketItems: Record<number, MistakeItem[]> = {};
    buckets.forEach(b => { bucketItems[b] = allMistakes.filter(m => bucketOf(m.id) === b); });
    // Only the papers being uploaded are read in full.
    const local = await listPaperSummaries();
    const papers = (await Promise.all(paperIds.map(id => getLocalPaper(id)))).filter((p): p is LocalExamPaper => !!p);

    const now = Date.now();
    buckets.forEach(b => { meta.bucketRevs[b] = now; });
    const state = this.localState(meta, local, now);
    const writes = 1 + buckets.length + papers.length;
    if (!this.spend('commits', 1) || !this.spend('writes', writes)) return;

    this.set({ phase: 'syncing', error: undefined });
    const finish = (pushedPapers: string[]) => {
      const after = loadMeta();
      after.lastPushAt = now;
      after.bucketRevs = { ...after.bucketRevs, ...state.bucketRevs };
      saveMeta(after);
      // Papers beyond this commit's limit stay dirty for the next one.
      clearDirty(dirty.filter(k => !k.startsWith('p:') || pushedPapers.includes(k.slice(2))));
      this.set({ phase: 'idle', lastSyncAt: now });
      if (getDirty().length) this.schedulePush(BUDGET.minPushGapMs);
    };
    try {
      await this.backend!.commit(uid, { state, buckets: bucketItems, papers });
      finish(paperIds);
    } catch (e: any) {
      const code = String(e?.code || e?.message || e);
      const retryable = code.includes('unavailable') || code.includes('network') || code.includes('offline') || code.includes('deadline');
      if (retryable || !papers.length) { this.set({ phase: 'error', error: friendlyError(e) }); return; }
      // One bad paper (too large, odd data) must not block the rest: send the
      // small things first, then each paper on its own, and set aside any the
      // cloud refuses.
      try {
        const refused: string[] = [];
        for (const p of papers) {
          try { await this.backend!.commit(uid, { papers: [p] }); } catch (pe) {
            const pc = String((pe as any)?.code || pe);
            if (pc.includes('unavailable') || pc.includes('network')) throw pe;
            refused.push(p.id);
          }
        }
        const m = loadMeta();
        m.rejected = [...new Set([...(m.rejected || []), ...refused])].slice(-100);
        saveMeta(m);
        // The paper index leaves out the refused ones, so other devices don't look for them.
        await this.backend!.commit(uid, { state: this.localState({ ...m, bucketRevs: state.bucketRevs }, local, now), buckets: bucketItems });
        finish(paperIds);
      } catch (e2) {
        this.set({ phase: 'error', error: friendlyError(e2) });
      }
    }
  }

  /** The state document as this device sees it. */
  private localState(meta: SyncMeta, papers: { id: string; timestamp: number }[], now: number): RemoteState {
    const name = this.status.user?.displayName || undefined;
    return {
      schema: 1,
      updatedAt: now,
      deviceId: meta.deviceId,
      bucketRevs: { ...meta.bucketRevs },
      paperIndex: papers.filter(p => !(meta.rejected || []).includes(p.id)).slice(0, 200).map(p => ({ id: p.id, t: p.timestamp })),
      game: getGame(),
      slots: loadSlots(),
      tasks: loadTasks(),
      notes: loadNotes(),
      courses: loadCourses(),
      settings: loadSettings(),
      topicProgress: readJson<TopicProgress[]>(TOPIC_PROGRESS_KEY, []),
      attempts: readJson<AttemptRecord[]>(ATTEMPTS_KEY, []).slice(0, 150),
      prefs: readJson<SyncedPrefs | null>(LAST_PREFS_KEY, null),
      profile: { displayName: name },
    };
  }

  // ---------------------------------------------------------------- pull

  async pull(afterSignIn = false): Promise<void> {
    if (!this.backend || !this.status.user) return;
    if (this.running) await this.running;
    this.running = this.doPull(afterSignIn).finally(() => { this.running = null; });
    return this.running;
  }

  private async doPull(afterSignIn: boolean) {
    const uid = this.status.user!.uid;
    if (!this.spend('reads', 1)) return;
    this.set({ phase: 'syncing', error: undefined });
    try {
      const remote = await this.backend!.pullState(uid);
      const meta = loadMeta();
      meta.lastPullAt = Date.now();
      saveMeta(meta);
      if (!remote) {
        // First sign-in with this account: upload everything on this device.
        markDirty('state', ...Array.from({ length: MISTAKE_BUCKETS }, (_, b) => `m:${b}`));
        (await listPaperSummaries()).slice(0, 200).forEach(p => markDirty(`p:${p.id}`));
        this.set({ phase: 'idle' });
        this.schedulePush(1000);
        return;
      }
      const restored = await this.mergeRemote(uid, remote, meta);
      this.set({ phase: 'idle', lastSyncAt: Date.now(), restored: afterSignIn && (restored.papers || restored.mistakes || restored.slots) ? restored : undefined });
      if (restored.papers || restored.mistakes || restored.slots || restored.other) this.onRestore?.();
      if (getDirty().length) this.schedulePush(5000);
    } catch (e: any) {
      this.set({ phase: 'error', error: friendlyError(e) });
    }
  }

  private async mergeRemote(uid: string, remote: RemoteState, meta: SyncMeta) {
    const restored = { papers: 0, mistakes: 0, slots: 0, other: false };

    // Small things: timetable, streaks, settings, progress, history list, exam setup.
    const localSlots = loadSlots();
    const slots = newerWins<StudySlot>(localSlots, remote.slots || {});
    if (stable(slots) !== stable(localSlots)) {
      restored.slots = Object.values(slots).filter(s => !s.deleted).length - Object.values(localSlots).filter(s => !s.deleted).length;
      replaceSlots(slots);
      restored.other = true;
    }
    const localTasks = loadTasks();
    const tasks = newerWins<PlanTask>(localTasks, remote.tasks || {});
    if (stable(tasks) !== stable(localTasks)) { replaceTasks(tasks); restored.other = true; }
    const localNotes = loadNotes();
    const notes = newerWins<MemoryNote>(localNotes, remote.notes || {});
    if (stable(notes) !== stable(localNotes)) { replaceNotes(notes); restored.other = true; }
    const localCourses = loadCourses();
    const courses = newerWins<Course>(localCourses, remote.courses || {});
    if (stable(courses) !== stable(localCourses)) { replaceCourses(courses); restored.other = true; }
    const localGame = getGame();
    const game = mergeGame(localGame, remote.game || emptyGame());
    if (stable(game) !== stable(localGame)) { saveGame(game, { fromSync: true }); restored.other = true; }
    const settings = loadSettings();
    if (remote.settings && remote.settings.updatedAt > settings.updatedAt) { saveSettings(remote.settings, { fromSync: true }); restored.other = true; }
    const progress = readJson<TopicProgress[]>(TOPIC_PROGRESS_KEY, []);
    const mergedProgress = mergeTopicProgress(progress, remote.topicProgress || []);
    if (stable(mergedProgress) !== stable(progress)) { safeSetItem(TOPIC_PROGRESS_KEY, JSON.stringify(mergedProgress)); restored.other = true; }
    const attempts = readJson<AttemptRecord[]>(ATTEMPTS_KEY, []);
    const mergedAttempts = mergeAttempts(attempts, remote.attempts || []);
    if (stable(mergedAttempts) !== stable(attempts)) { safeSetItem(ATTEMPTS_KEY, JSON.stringify(mergedAttempts)); restored.other = true; }
    if (remote.prefs && !safeGetItem(LAST_PREFS_KEY)) { safeSetItem(LAST_PREFS_KEY, JSON.stringify(remote.prefs)); restored.other = true; }

    // Mistake buckets changed elsewhere since this device last merged them.
    const stale = Object.entries(remote.bucketRevs || {})
      .filter(([b, rev]) => rev > (meta.bucketRevs[b] || 0))
      .map(([b]) => +b);
    if (stale.length && this.spend('reads', stale.length)) {
      const before = loadMistakes();
      const fetched = await this.backend!.pullBuckets(uid, stale);
      const incoming: Record<string, MistakeItem> = {};
      Object.values(fetched).flat().forEach(m => { incoming[m.id] = m; });
      const merged = newerWins<MistakeItem>(before, incoming);
      restored.mistakes = Object.values(merged).filter(m => !m.deleted).length - Object.values(before).filter(m => !m.deleted).length;
      replaceMistakes(merged);
      // Local items newer than the cloud's go back up.
      Object.values(before).forEach(m => {
        const r = incoming[m.id];
        if (stale.includes(bucketOf(m.id)) && (!r || m.updatedAt > r.updatedAt)) markDirty(`m:${bucketOf(m.id)}`);
      });
      const after = loadMeta();
      stale.forEach(b => { after.bucketRevs[b] = remote.bucketRevs[b]; });
      saveMeta(after);
    }

    // Papers this device doesn't have (newest first, a bounded number per start).
    const localIds = new Set((await listPaperSummaries()).map(p => p.id));
    const missing = (remote.paperIndex || []).filter(p => !localIds.has(p.id)).slice(0, BUDGET.papersPerRestore).map(p => p.id);
    if (missing.length && this.spend('reads', missing.length)) {
      const papers = await this.backend!.pullPapers(uid, missing);
      for (const p of papers) await saveLocalPaper(p);
      restored.papers = papers.length;
    }
    // Local papers the cloud doesn't list yet.
    const remoteIds = new Set((remote.paperIndex || []).map(p => p.id));
    const refused = new Set(loadMeta().rejected || []);
    (await listPaperSummaries()).slice(0, 200).filter(p => !remoteIds.has(p.id) && !refused.has(p.id)).forEach(p => markDirty(`p:${p.id}`));

    // If this device knows anything the cloud doesn't, the state doc goes back up.
    const mine = this.localState(loadMeta(), await listPaperSummaries(), Date.now());
    if (stable({ ...mine, updatedAt: 0, deviceId: '', bucketRevs: {} }) !== stable({ ...remote, updatedAt: 0, deviceId: '', bucketRevs: {} })) markDirty('state');
    return restored;
  }
}

export function friendlyError(e: any): string {
  const code = String(e?.code || e?.message || e);
  if (code.includes('operation-not-allowed')) return 'Cloud accounts are not switched on yet. Your progress is still saved on this device.';
  if (code.includes('email-already-in-use')) return 'That email already has an account. Sign in instead.';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'Email or password is wrong.';
  if (code.includes('invalid-email')) return 'Enter a valid email address.';
  if (code.includes('weak-password')) return 'Use at least 6 characters for the password.';
  if (code === 'canceled' || code.includes('popup-closed') || code.includes('cancelled-popup')) return 'Sign-in canceled.';
  if (code.includes('not set up for this app')) {
    // The Android app says what Google needs registered (package and signing SHA-1).
    const setup = code.match(/package (\S+) with SHA-1 ([0-9A-F:]+|unknown)/);
    return setup
      ? `Google sign-in isn't switched on for this app yet; use email for now. Setup: package ${setup[1]}, SHA-1 ${setup[2]}.`
      : 'Google sign-in is being set up for the app. Use email for now.';
  }
  if (code.includes('google-token-rejected')) return 'Firebase did not accept the Google sign-in. Check that Google is enabled under Authentication and that this app is registered in the same Firebase project.';
  if (code.includes('account-exists-with-different-credential')) return 'This email already signs in another way. Use email and password.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Wait a minute and try again.';
  if (code.includes('network') || code.includes('unavailable') || code.includes('offline')) return 'No connection. Changes are saved here and will sync later.';
  if (code.includes('permission-denied')) return 'The cloud refused this account’s data (database rules). Your progress is safe on this device.';
  if (code.includes('resource-exhausted')) return 'Cloud sync is resting for today (free-tier limit). It resumes tomorrow; nothing is lost.';
  return 'Sync failed. Your progress is safe on this device and will sync later.';
}

// ------------------------------------------------------------------ singleton

let engine: SyncEngine | null = null;

/** The app's engine; the Firebase backend is loaded lazily so tests and offline starts stay light. */
export function getSyncEngine(): SyncEngine {
  if (!engine) engine = new SyncEngine(null);
  return engine;
}

export async function initSync(onRestore: () => void): Promise<SyncEngine> {
  if (engine && engine.backendName !== 'none') return engine;
  try {
    const { firestoreBackend } = await import('./firestoreBackend');
    engine = new SyncEngine(firestoreBackend);
  } catch {
    engine = new SyncEngine(null);
  }
  engine.start(onRestore);
  return engine;
}

/** For tests. */
export const setSyncEngineForTests = (e: SyncEngine | null) => { engine = e; };
