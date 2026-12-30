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
 * timetable (alarms are re-armed), streaks and badges, and the library: course
 * syllabuses and every generated practice or mock paper, those written ahead
 * included (pushLibrary, mergeLibrary). AI keys never leave the device.
 *
 * The library is a separate step after everything else: whatever goes wrong
 * with it, the rest of the backup is already done.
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
import { withLimit } from '../../lib/async';
import { cachedPaperIds, deletePaper, getPaper, savePaper, type CachedPaper, type PaperChange } from '../paperCache';
import { joinProgress, progressKey, upgradeProgress } from '../study/progression';
import { restoreSyllabus, syllabusBackups } from '../syllabus';
import { clearLastStudent } from './lastStudent';
import { LIBRARY_SCHEMA, type CloudUser, type LibraryCommit, type RemoteState, type SyncBackend, type SyncedPrefs } from './types';

export const LAST_PREFS_KEY = 'edu_quest_last_prefs';
const META_KEY = 'eq_sync_meta_v1';
const TOPIC_PROGRESS_KEY = 'topic_progress';
const ATTEMPTS_KEY = 'edu_quest_history';

export const BUDGET = {
  commitsPerDay: 80,
  writesPerDay: 400,
  readsPerDay: 300,
  minPushGapMs: 60_000,
  debounceMs: 20_000,
  /** Pull again when the app comes back after this long. */
  resumePullMs: 30 * 60_000,
  papersPerCommit: 10,
  papersPerRestore: 60,
  /** Generated papers and syllabuses in one commit. */
  setsPerCommit: 10,
  /** A cloud request that hasn't answered by now is given up and tried again later. */
  requestMs: 45_000,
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
  /** Generated papers and syllabuses the cloud and this device agree on: id -> time. */
  lib: { sets: Record<string, number>; syllabuses: Record<string, number> };
  usage: { day: string; reads: number; writes: number; commits: number };
}

/** `switched`: a different account signed in, so the last student's data was cleared. */
export type RestoreHandler = (change?: { switched: boolean; syllabuses?: number }) => void;

export type SyncPhase = 'disabled' | 'signed-out' | 'idle' | 'syncing' | 'error' | 'over-budget';

export interface SyncStatus {
  phase: SyncPhase;
  user: CloudUser | null;
  lastSyncAt: number;
  pending: number;
  error?: string;
  /** Set right after a sign-in brought data back. */
  restored?: { papers: number; mistakes: number; slots: number; sets?: number; syllabuses?: number };
  /** The library can't be backed up (the rest is). */
  libraryError?: string;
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
    lib: { sets: meta.lib?.sets || {}, syllabuses: meta.lib?.syllabuses || {} },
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
    const key = progressKey(p); // exam and topic name; the id alone for older records
    const cur = by.get(key);
    by.set(key, cur ? joinProgress(cur, p) : p);
  });
  return [...by.values()];
}

export function mergeAttempts(a: AttemptRecord[], b: AttemptRecord[]): AttemptRecord[] {
  const by = new Map<string, AttemptRecord>();
  [...a, ...b].forEach(r => by.set(r.id, r));
  return [...by.values()].sort((x, y) => y.timestamp - x.timestamp).slice(0, 150);
}

const stable = (v: unknown) => JSON.stringify(v);

// ------------------------------------------------------------------ library

/** Dirty keys of the library: c:<paper id> saved, x:<paper id> removed, y:<syllabus id>. */
const isLibKey = (k: string) => /^[cxy]:/.test(k);

/** A generated paper was saved or removed on this device: remember it for the backup. */
export function noteCachedPaper({ id, kind }: PaperChange): void {
  if (kind === 'saved') { markDirty(`c:${id}`); return; }
  clearDirty([`c:${id}`]);
  if (loadMeta().lib.sets[id]) markDirty(`x:${id}`); // only what the cloud has needs removing there
}

/** A paper from the backup, checked; fields an older or newer version left out are filled in. null: unusable. */
export function readBackedUpPaper(raw: unknown): CachedPaper | null {
  const p = raw as (Partial<CachedPaper> & { ownerUid?: string; schema?: number }) | null;
  if (!p || typeof p.id !== 'string' || typeof p.key !== 'string' || !Array.isArray(p.questions)) return null;
  const { ownerUid: _owner, schema: _schema, ...paper } = p;
  const questions = p.questions.filter(q => q && typeof q.id === 'string' && Array.isArray(q.options) && typeof q.correctAnswer === 'number');
  if (!questions.length) return null;
  const sections = Array.isArray(p.sections) && p.sections.length ? p.sections : [{ name: questions[0].section || '', planned: questions.length }];
  return {
    ...paper,
    id: p.id, key: p.key, questions, sections,
    title: p.title || 'Practice paper',
    mode: p.mode === 'mock' ? 'mock' : 'practice',
    durationSeconds: Number(p.durationSeconds) || questions.length * 90,
    complete: p.complete ?? questions.length >= sections.reduce((n, s) => n + s.planned, 0),
    createdAt: Number(p.createdAt) || Date.now(),
    updatedAt: Number(p.updatedAt) || Number(p.createdAt) || 1,
    attempts: Number(p.attempts) || 0,
  };
}

const codeOf = (e: any) => String(e?.code || e?.message || e);
const isTemporary = (e: any) => /unavailable|network|offline|deadline|resource-exhausted/.test(codeOf(e));

// ------------------------------------------------------------------ engine

export class SyncEngine {
  private status: SyncStatus;
  private listeners = new Set<(s: SyncStatus) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private unsubAuth: (() => void) | null = null;
  private onRestore: RestoreHandler | null = null;
  /** This session the cloud refuses the library, or a newer app version wrote it: nothing is sent. */
  private libraryClosed = false;
  private offOnline = () => {};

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

  /** What the next push would send. */
  private pendingKeys(): string[] {
    const dirty = getDirty();
    return this.libraryClosed || !this.backend?.commitLibrary ? dirty.filter(k => !isLibKey(k)) : dirty;
  }

  private online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

  /** A cloud request with a time limit: offline, Firestore would wait for ever. */
  private net = <T>(work: Promise<T>): Promise<T> => withLimit(work, BUDGET.requestMs, 'unavailable: the cloud did not answer');

  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, pending: this.pendingKeys().length, ...patch };
    this.listeners.forEach(fn => fn(this.status));
  }

  /** Starts listening for the signed-in user; `onRestore` runs after cloud data was merged in, and after an account switch. */
  start(onRestore: RestoreHandler) {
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
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') this.flush();
        else if (Date.now() - loadMeta().lastPullAt > BUDGET.resumePullMs) this.pull().catch(() => {});
      };
      // Back online: read what this device missed, then send what waited.
      const onOnline = () => { this.pull().then(() => { if (this.pendingKeys().length) this.schedulePush(3000); }).catch(() => {}); };
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('online', onOnline);
      this.offOnline = () => { document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('online', onOnline); };
    }
  }

  /**
   * Binds the data on this device to one account (users/{uid}/... in the cloud).
   *  - Guest data (never signed in) is adopted by the first account: all of it is uploaded.
   *  - The same account again: nothing changes.
   *  - A different account: this device's copy of the previous account is cleared,
   *    then the new account's data is restored from the cloud. The previous
   *    student's AI keys, attached files and Lens session go too (lastStudent.ts).
   */
  private async bindAccount(uid: string) {
    const meta = loadMeta();
    if (meta.boundUid === uid) {
      meta.uid = uid;
      saveMeta(meta);
      return;
    }
    this.libraryClosed = false;
    if (meta.boundUid) {
      const unsent = new Set(getDirty());
      clearAccountData();
      await clearLastStudent();
      // The last student's generated papers: those safe in their backup leave
      // the phone. Any others stay, but never go into the new account.
      const kept: Record<string, number> = {};
      for (const id of await cachedPaperIds() || []) {
        if (meta.lib.sets[id] && !unsent.has(`c:${id}`)) await deletePaper(id, { silent: true });
        else kept[id] = 1;
      }
      meta.lib = { sets: kept, syllabuses: Object.fromEntries(syllabusBackups().map(s => [s.id, s.at])) };
      await clearLocalPapers();
      [TOPIC_PROGRESS_KEY, ATTEMPTS_KEY, LAST_PREFS_KEY].forEach(k => { try { localStorage.removeItem(k); } catch { /* */ } });
      meta.bucketRevs = {};
      meta.lastPullAt = 0;
      meta.rejected = [];
      this.onRestore?.({ switched: true });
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
    this.offOnline();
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
    if (this.status.user && this.pendingKeys().length) await this.push(true).catch(() => {});
  }

  async push(force = false): Promise<void> {
    if (!this.backend || !this.status.user || !this.online()) return; // offline: 'online' sends it
    if (this.running) { await this.running; }
    const dirty = this.pendingKeys();
    if (!dirty.length) return;
    const meta = loadMeta();
    const gap = Date.now() - meta.lastPushAt;
    if (!force && gap < BUDGET.minPushGapMs) { this.schedulePush(BUDGET.minPushGapMs - gap + 500); return; }
    this.running = this.doPush(dirty.filter(k => !isLibKey(k)))
      .then(sent => (sent ? this.pushLibrary(dirty.filter(isLibKey)) : undefined))
      .finally(() => { this.running = null; });
    return this.running;
  }

  /** False when it failed: the library then waits too. */
  private async doPush(dirty: string[]): Promise<boolean> {
    if (!dirty.length) return true;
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
    if (!this.spend('commits', 1) || !this.spend('writes', writes)) return false;

    this.set({ phase: 'syncing', error: undefined });
    const finish = (pushedPapers: string[]) => {
      const after = loadMeta();
      after.lastPushAt = now;
      after.bucketRevs = { ...after.bucketRevs, ...state.bucketRevs };
      saveMeta(after);
      // Papers beyond this commit's limit stay dirty for the next one.
      clearDirty(dirty.filter(k => !k.startsWith('p:') || pushedPapers.includes(k.slice(2))));
      this.set({ phase: 'idle', lastSyncAt: now });
      if (this.pendingKeys().length) this.schedulePush(BUDGET.minPushGapMs);
    };
    try {
      await this.net(this.backend!.commit(uid, { state, buckets: bucketItems, papers }));
      finish(paperIds);
      return true;
    } catch (e: any) {
      const code = String(e?.code || e?.message || e);
      const retryable = code.includes('unavailable') || code.includes('network') || code.includes('offline') || code.includes('deadline');
      if (retryable || !papers.length) { this.set({ phase: 'error', error: friendlyError(e) }); return false; }
      // One bad paper (too large, odd data) must not block the rest: send the
      // small things first, then each paper on its own, and set aside any the
      // cloud refuses.
      try {
        const refused: string[] = [];
        for (const p of papers) {
          try { await this.net(this.backend!.commit(uid, { papers: [p] })); } catch (pe) {
            const pc = String((pe as any)?.code || pe);
            if (pc.includes('unavailable') || pc.includes('network')) throw pe;
            refused.push(p.id);
          }
        }
        const m = loadMeta();
        m.rejected = [...new Set([...(m.rejected || []), ...refused])].slice(-100);
        saveMeta(m);
        // The paper index leaves out the refused ones, so other devices don't look for them.
        await this.net(this.backend!.commit(uid, { state: this.localState({ ...m, bucketRevs: state.bucketRevs }, local, now), buckets: bucketItems }));
        finish(paperIds);
        return true;
      } catch (e2) {
        this.set({ phase: 'error', error: friendlyError(e2) });
        return false;
      }
    }
  }

  /** Sends changed syllabuses and generated papers. Never throws; what failed stays marked for the next push. */
  private async pushLibrary(dirty: string[]): Promise<void> {
    if (!dirty.length || !this.backend?.commitLibrary || this.libraryClosed) return;
    const uid = this.status.user?.uid;
    if (!uid) return;
    const pick = (kind: string, max: number) => dirty.filter(k => k.startsWith(`${kind}:`)).slice(0, max).map(k => k.slice(2));
    const setIds = pick('c', BUDGET.setsPerCommit);
    const sylIds = pick('y', BUDGET.setsPerCommit);
    const removedSets = pick('x', 100);
    const sets = (await Promise.all(setIds.map(id => getPaper(id)))).filter((p): p is CachedPaper => !!p);
    const syllabuses = syllabusBackups().filter(s => sylIds.includes(s.id));
    const keys = [...setIds.map(id => `c:${id}`), ...sylIds.map(id => `y:${id}`), ...removedSets.map(id => `x:${id}`)];
    const count = sets.length + syllabuses.length + removedSets.length;
    if (!count) { clearDirty(keys); this.set({}); return; } // changed and gone again
    if (!this.spend('commits', 1) || !this.spend('writes', count + 1)) return;

    /** Marks these as agreed with the cloud. A paper changed while it was sent stays marked. */
    const agree = async (c: LibraryCommit) => {
      const meta = loadMeta();
      c.sets.forEach(p => { meta.lib.sets[p.id] = p.updatedAt; });
      c.syllabuses.forEach(s => { meta.lib.syllabuses[s.id] = s.at; });
      c.removedSets.forEach(id => { delete meta.lib.sets[id]; });
      meta.lastPushAt = Date.now();
      saveMeta(meta);
      const now = new Map((await Promise.all(c.sets.map(p => getPaper(p.id)))).map(p => [p?.id, p?.updatedAt]));
      clearDirty([
        ...c.sets.filter(p => now.get(p.id) === p.updatedAt).map(p => `c:${p.id}`),
        ...c.syllabuses.map(s => `y:${s.id}`), ...c.removedSets.map(id => `x:${id}`),
      ]);
    };
    const change: LibraryCommit = { sets, syllabuses, removedSets };
    const gone = keys.filter(k => (k[0] === 'c' && !sets.some(p => `c:${p.id}` === k)) || (k[0] === 'y' && !syllabuses.some(s => `y:${s.id}` === k)));
    this.set({ phase: 'syncing' });
    try {
      try {
        await this.net(this.backend.commitLibrary(uid, change));
        await agree(change);
      } catch (e) {
        if (isTemporary(e)) throw e;
        // One document the cloud refuses must not hold back the others.
        const none = { sets: [], syllabuses: [], removedSets: [] };
        const single: LibraryCommit[] = [
          ...syllabuses.map(s => ({ ...none, syllabuses: [s] })), ...sets.map(p => ({ ...none, sets: [p] })),
          ...(removedSets.length ? [{ ...none, removedSets }] : []),
        ];
        const refused: LibraryCommit[] = [];
        for (const one of single) {
          try { await this.net(this.backend.commitLibrary(uid, one)); await agree(one); } catch (e1) {
            if (isTemporary(e1)) throw e1;
            refused.push(one);
          }
        }
        if (refused.length === single.length && codeOf(e).includes('permission')) throw e; // not this document: all of them
        for (const one of refused) await agree(one); // set aside until it changes
      }
      clearDirty(gone);
      this.set({ phase: 'idle', lastSyncAt: Date.now(), libraryError: undefined });
      if (this.pendingKeys().length) this.schedulePush(BUDGET.minPushGapMs);
    } catch (e) {
      if (!isTemporary(e)) this.libraryClosed = true;
      console.warn('Syllabuses and practice papers were not backed up:', e);
      this.set({ phase: 'idle', libraryError: isTemporary(e) ? undefined : friendlyError(e) });
    }
  }

  /** Brings back syllabuses and generated papers this device lacks or has an older copy of. Never throws. */
  private async mergeLibrary(uid: string): Promise<{ sets: number; syllabuses: number }> {
    const got = { sets: 0, syllabuses: 0 };
    if (!this.backend?.pullLibrary || !this.spend('reads', 1)) return got;
    try {
      const remote = await this.net(this.backend.pullLibrary(uid));
      const remoteSets = remote?.sets || {};
      const remoteSyl = remote?.syllabuses || {};
      this.libraryClosed = Number(remote?.schema || 0) > LIBRARY_SCHEMA; // read what we can, change nothing
      const meta = loadMeta();
      const time = (e?: { t?: number }) => Number(e?.t) || 0;

      const localSyl = new Map(syllabusBackups().map(s => [s.id, s.at]));
      const needSyl = Object.keys(remoteSyl).filter(id => time(remoteSyl[id]) > (localSyl.get(id) || 0))
        .sort((a, b) => time(remoteSyl[b]) - time(remoteSyl[a])).slice(0, 30);
      if (needSyl.length && this.spend('reads', needSyl.length)) {
        for (const raw of await this.net(this.backend.pullSyllabuses!(uid, needSyl))) if (restoreSyllabus(raw)) got.syllabuses++;
        needSyl.forEach(id => { meta.lib.syllabuses[id] = time(remoteSyl[id]); });
      }
      localSyl.forEach((at, id) => { if (at > Math.max(time(remoteSyl[id]), meta.lib.syllabuses[id] || 0)) markDirty(`y:${id}`); });

      const ids = await cachedPaperIds();
      if (ids) { // null: the paper store can't be read just now
        const local = new Set(ids);
        const removed = new Set(getDirty().filter(k => k.startsWith('x:')).map(k => k.slice(2)));
        const need = Object.keys(remoteSets)
          .filter(id => !removed.has(id) && (!local.has(id) || time(remoteSets[id]) > (meta.lib.sets[id] || 0)))
          .sort((a, b) => Number(!!remoteSets[b].ready) - Number(!!remoteSets[a].ready) || time(remoteSets[b]) - time(remoteSets[a]))
          .slice(0, BUDGET.papersPerRestore);
        if (need.length && this.spend('reads', need.length)) {
          for (const raw of await this.net(this.backend.pullSets!(uid, need))) {
            const paper = readBackedUpPaper(raw);
            const here = paper && await getPaper(paper.id);
            if (paper && (!here || paper.updatedAt > here.updatedAt)) { await savePaper(paper, { silent: true }); got.sets++; }
          }
          need.forEach(id => { meta.lib.sets[id] = time(remoteSets[id]); });
        }
        ids.forEach(id => { if (!remoteSets[id] && !meta.lib.sets[id]) markDirty(`c:${id}`); });
      }
      const after = loadMeta();
      after.lib = meta.lib;
      saveMeta(after);
    } catch (e) {
      console.warn('Syllabuses and practice papers were not read from the backup:', e);
      if (!isTemporary(e)) { this.libraryClosed = true; this.set({ libraryError: friendlyError(e) }); }
    }
    return got;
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
    if (!this.backend || !this.status.user || !this.online()) return;
    if (this.running) await this.running;
    this.running = this.doPull(afterSignIn).finally(() => { this.running = null; });
    return this.running;
  }

  private async doPull(afterSignIn: boolean) {
    const uid = this.status.user!.uid;
    if (!this.spend('reads', 1)) return;
    this.set({ phase: 'syncing', error: undefined });
    try {
      const remote = await this.net(this.backend!.pullState(uid));
      const meta = loadMeta();
      meta.lastPullAt = Date.now();
      saveMeta(meta);
      if (!remote) {
        // First sign-in with this account: upload everything on this device.
        markDirty('state', ...Array.from({ length: MISTAKE_BUCKETS }, (_, b) => `m:${b}`));
        (await listPaperSummaries()).slice(0, 200).forEach(p => markDirty(`p:${p.id}`));
        await this.mergeLibrary(uid);
        this.set({ phase: 'idle' });
        this.schedulePush(1000);
        return;
      }
      const restored = { ...await this.mergeRemote(uid, remote, meta), ...await this.mergeLibrary(uid) };
      const any = restored.papers || restored.mistakes || restored.slots || restored.sets || restored.syllabuses;
      this.set({ phase: 'idle', lastSyncAt: Date.now(), restored: afterSignIn && any ? restored : undefined });
      if (any || restored.other) this.onRestore?.({ switched: false, syllabuses: restored.syllabuses });
      if (this.pendingKeys().length) this.schedulePush(5000);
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
    const attempts = readJson<AttemptRecord[]>(ATTEMPTS_KEY, []);
    const mergedAttempts = mergeAttempts(attempts, remote.attempts || []);
    if (stable(mergedAttempts) !== stable(attempts)) { safeSetItem(ATTEMPTS_KEY, JSON.stringify(mergedAttempts)); restored.other = true; }
    // After the attempts: they name the topics of records an older version wrote.
    const progress = readJson<TopicProgress[]>(TOPIC_PROGRESS_KEY, []);
    const mergedProgress = upgradeProgress(mergeTopicProgress(progress, remote.topicProgress || []), mergedAttempts);
    if (stable(mergedProgress) !== stable(progress)) { safeSetItem(TOPIC_PROGRESS_KEY, JSON.stringify(mergedProgress)); restored.other = true; }
    if (remote.prefs && !safeGetItem(LAST_PREFS_KEY)) { safeSetItem(LAST_PREFS_KEY, JSON.stringify(remote.prefs)); restored.other = true; }

    // Mistake buckets changed elsewhere since this device last merged them.
    const stale = Object.entries(remote.bucketRevs || {})
      .filter(([b, rev]) => rev > (meta.bucketRevs[b] || 0))
      .map(([b]) => +b);
    if (stale.length && this.spend('reads', stale.length)) {
      const before = loadMistakes();
      const fetched = await this.net(this.backend!.pullBuckets(uid, stale));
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
      const papers = await this.net(this.backend!.pullPapers(uid, missing));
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
  if (code.includes('not set up for this app')) return 'Google sign-in is being set up for the app. Use email for now.';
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

export async function initSync(onRestore: RestoreHandler): Promise<SyncEngine> {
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
