import type { Question } from '../types';

/**
 * Every attempted paper, kept on this device only: the questions with their
 * solutions, the student's answers and the questions marked for review.
 * Stored in IndexedDB (room for hundreds of papers); falls back to
 * localStorage when IndexedDB is unavailable.
 */
export interface LocalExamPaper {
  id: string;
  createdAt: string;
  timestamp: number;
  examType: string;
  className?: string;
  language?: string;
  subject?: string;
  section?: string;
  topicId?: string;
  topicName?: string;
  mode: 'mock' | 'practice';
  score: number;
  total: number;
  accuracy: number;
  timeSpentSeconds?: number;
  questions: Question[];
  userAnswers: (number | null)[];
  /** Ids of questions marked for review (low confidence). */
  marked?: string[];
  /** Ids of questions the student opened; unopened, unanswered ones are not misses. */
  seen?: string[];
}

/**
 * One answered question, reduced to what weak-area analysis needs:
 * [section, concept, outcome] where outcome is w (wrong or skipped),
 * u (correct but marked unsure) or c (correct).
 */
export type ConceptMark = [section: string, concept: string, outcome: 'w' | 'u' | 'c'];

/**
 * A paper without its questions: what Home, History, Study Plan and the
 * weak-area finder read. Kept in its own store so listing 200 papers never
 * reads (or parses) the questions, solutions and images.
 */
export type PaperSummary = Omit<LocalExamPaper, 'questions' | 'userAnswers' | 'marked' | 'seen'> & {
  digest: ConceptMark[];
};

/** The fields the history screen and review need; Firestore papers fit too.
 *  Papers saved on this device are listed without questions; review loads them by id. */
export interface HistoryPaper {
  id?: string;
  examType: string;
  topicId?: string;
  topicName?: string;
  section?: string;
  subject?: string;
  score: number;
  total: number;
  accuracy: number;
  timeSpentSeconds?: number;
  questions?: Question[];
  userAnswers?: (number | null)[];
  createdAt: string;
  marked?: string[];
}

// Store and database names never change with the app version: an update must
// find the same data. Schema changes only ever add stores (forward-only).
const DB_NAME = 'eduquest-local';
const DB_VERSION = 2;
const STORE = 'papers';
const META = 'paper_meta';
const BACKUPS = 'backups';
const MAX_PAPERS = 200;
const LS_KEY = 'edu_quest_papers';
const LS_MAX = 25;
/** Full papers kept in memory: reopening a recent paper costs no database read. */
const LRU_SIZE = 5;

const norm = (s?: string) => (s || '').trim().toLowerCase();

/** The weak-area digest of a full paper (see ConceptMark). */
export function digestPaper(paper: Pick<LocalExamPaper, 'questions' | 'userAnswers' | 'marked' | 'seen' | 'mode' | 'topicName' | 'section'>): ConceptMark[] {
  const marked = new Set(paper.marked || []);
  const seen = paper.seen ? new Set(paper.seen) : null;
  const out: ConceptMark[] = [];
  (paper.questions || []).forEach((q, i) => {
    if (!q) return;
    const section = q.section || paper.section || '';
    const name = (q.concept || q.category || (paper.mode === 'practice' ? paper.topicName : '') || section || '').trim();
    if (!name) return;
    const answer = paper.userAnswers?.[i];
    // A question the student never opened (paper submitted early) says nothing.
    if ((answer === null || answer === undefined) && seen && !seen.has(q.id)) return;
    const wrong = answer === null || answer === undefined || answer !== q.correctAnswer;
    out.push([section, name, wrong ? 'w' : marked.has(q.id) ? 'u' : 'c']);
  });
  return out;
}

/** The light record listed on Home and History. */
export function summarize(paper: LocalExamPaper): PaperSummary {
  const { questions: _q, userAnswers: _a, marked: _m, seen: _s, ...meta } = paper;
  return { ...meta, digest: digestPaper(paper) };
}

// ------------------------------------------------------------------ LRU

const lru = new Map<string, LocalExamPaper>();
const remember = (p: LocalExamPaper) => {
  lru.delete(p.id);
  lru.set(p.id, p);
  while (lru.size > LRU_SIZE) lru.delete(lru.keys().next().value as string);
};

// ------------------------------------------------------------------ database

let dbPromise: Promise<IDBDatabase | null> | null = null;

const openDb = (): Promise<IDBDatabase | null> => {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = ev => {
        const db = req.result;
        const tx = req.transaction!;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('timestamp', 'timestamp');
        if (!db.objectStoreNames.contains(BACKUPS)) db.createObjectStore(BACKUPS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(META)) {
          const meta = db.createObjectStore(META, { keyPath: 'id' });
          meta.createIndex('timestamp', 'timestamp');
          // v1 -> v2: build the light index from the papers already saved, in
          // the upgrade transaction itself, so no reader ever sees half of it.
          if ((ev.oldVersion || 0) >= 1) {
            const cursor = tx.objectStore(STORE).openCursor();
            cursor.onsuccess = () => {
              const c = cursor.result;
              if (!c) return;
              if (isPaper(c.value)) meta.put(summarize(normalizePaper(c.value)));
              c.continue();
            };
          }
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // Another tab (or an older copy) asking to upgrade: let it.
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
};

const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error);
});

const request = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

const readLs = (): LocalExamPaper[] => {
  try {
    const list = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

const writeLs = (list: LocalExamPaper[]) => {
  // Drop the oldest papers until the list fits in storage.
  for (let keep = Math.min(list.length, LS_MAX); keep >= 0; keep = keep === 0 ? -1 : Math.floor(keep / 2)) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(list.slice(0, keep)));
      return;
    } catch { /* quota: try fewer */ }
  }
};

const isPaper = (p: any): p is LocalExamPaper =>
  !!p && typeof p.id === 'string' && Array.isArray(p.questions) && Array.isArray(p.userAnswers) && typeof p.total === 'number';

const isSummary = (p: any): p is PaperSummary =>
  !!p && typeof p.id === 'string' && typeof p.total === 'number' && Array.isArray(p.digest);

/** Older papers may miss fields added later; readers fill them in, never fail. */
export const normalizePaper = (p: LocalExamPaper): LocalExamPaper => {
  const timestamp = typeof p.timestamp === 'number' && p.timestamp > 0 ? p.timestamp : (Date.parse(p.createdAt) || 0);
  return {
    ...p,
    timestamp,
    createdAt: p.createdAt || new Date(timestamp).toISOString(),
    examType: p.examType || 'Exam',
    mode: p.mode === 'practice' ? 'practice' : 'mock',
    score: Number(p.score) || 0,
    accuracy: typeof p.accuracy === 'number' ? p.accuracy : (p.total > 0 ? Math.round(((Number(p.score) || 0) / p.total) * 100) : 0),
  };
};

const newestFirst = (a: { timestamp: number }, b: { timestamp: number }) => b.timestamp - a.timestamp;

/**
 * Light records of every saved paper, newest first: no questions are read.
 * This is what the app lists on start.
 */
export async function listPaperSummaries(): Promise<PaperSummary[]> {
  const db = await openDb();
  if (!db) return readLs().filter(isPaper).map(p => summarize(normalizePaper(p))).sort(newestFirst);
  try {
    const list = await request(db.transaction(META, 'readonly').objectStore(META).getAll());
    return (list || []).filter(isSummary).sort(newestFirst);
  } catch {
    return readLs().filter(isPaper).map(p => summarize(normalizePaper(p))).sort(newestFirst);
  }
}

/** One full paper (questions, answers), from memory when it was opened recently. */
export async function getLocalPaper(id: string, opts: { cache?: boolean } = {}): Promise<LocalExamPaper | null> {
  const keep = opts.cache !== false;
  const hit = lru.get(id);
  if (hit) { if (keep) remember(hit); return hit; }
  const db = await openDb();
  let found: LocalExamPaper | undefined;
  if (db) {
    try { found = await request(db.transaction(STORE, 'readonly').objectStore(STORE).get(id)); } catch { /* fall back */ }
  }
  if (!found) found = readLs().find(p => p.id === id);
  if (!isPaper(found)) return null;
  const paper = normalizePaper(found);
  if (keep) remember(paper);
  return paper;
}

/**
 * All saved papers in full, newest first. Reads every paper: only for
 * background work (cloud sync, the durable copy), never on start.
 */
export async function listLocalPapers(): Promise<LocalExamPaper[]> {
  const db = await openDb();
  if (!db) return readLs().filter(isPaper).map(normalizePaper).sort(newestFirst);
  try {
    const list = await request(db.transaction(STORE, 'readonly').objectStore(STORE).getAll());
    return (list || []).filter(isPaper).map(normalizePaper).sort(newestFirst);
  } catch {
    return readLs().filter(isPaper).map(normalizePaper).sort(newestFirst);
  }
}

type PaperListener = (change: { saved?: LocalExamPaper; deleted?: string; cleared?: boolean }) => void;
const listeners = new Set<PaperListener>();
/** Told about every save and delete (the durable on-device copy follows them). */
export const onPaperChange = (fn: PaperListener) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const emit = (c: Parameters<PaperListener>[0]) => listeners.forEach(fn => { try { fn(c); } catch { /* listener's problem */ } });

/** Saves a paper; the oldest ones are removed beyond the limit. */
export async function saveLocalPaper(paper: LocalExamPaper, opts: { silent?: boolean } = {}): Promise<void> {
  remember(paper);
  const db = await openDb();
  if (!db) {
    writeLs([paper, ...readLs().filter(p => p.id !== paper.id)].sort(newestFirst));
    if (!opts.silent) emit({ saved: paper });
    return;
  }
  try {
    const tx = db.transaction([STORE, META], 'readwrite');
    tx.objectStore(STORE).put(paper);
    tx.objectStore(META).put(summarize(paper));
    await done(tx);
    if (!opts.silent) emit({ saved: paper });
    // Prune by the light index: no full paper is read.
    const keys = await request(db.transaction(META, 'readonly').objectStore(META).index('timestamp').getAllKeys());
    if (keys.length > MAX_PAPERS) {
      const old = keys.slice(0, keys.length - MAX_PAPERS) as string[]; // index is oldest first
      const prune = db.transaction([STORE, META], 'readwrite');
      old.forEach(id => { prune.objectStore(STORE).delete(id); prune.objectStore(META).delete(id); lru.delete(id); });
      await done(prune);
      old.forEach(id => emit({ deleted: id }));
    }
  } catch {
    writeLs([paper, ...readLs().filter(p => p.id !== paper.id)].sort(newestFirst));
  }
}

export async function deleteLocalPaper(id: string): Promise<void> {
  lru.delete(id);
  const db = await openDb();
  if (db) {
    try {
      const tx = db.transaction([STORE, META], 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.objectStore(META).delete(id);
      await done(tx);
    } catch { /* fall through to localStorage */ }
  }
  writeLs(readLs().filter(p => p.id !== id));
  emit({ deleted: id });
}

/** Builds the record for a finished paper. */
export const makeLocalPaper = (input: Omit<LocalExamPaper, 'id' | 'createdAt' | 'timestamp' | 'accuracy'> & { timestamp?: number }): LocalExamPaper => {
  const timestamp = input.timestamp || Date.now();
  return {
    ...input,
    id: `local-${timestamp.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp,
    createdAt: new Date(timestamp).toISOString(),
    accuracy: input.total > 0 ? Math.round((input.score / input.total) * 100) : 0,
  };
};

/** Removes every saved paper. Only when a different account signs in on this device. */
export async function clearLocalPapers(): Promise<void> {
  lru.clear();
  const db = await openDb();
  if (db) {
    try {
      const tx = db.transaction([STORE, META], 'readwrite');
      tx.objectStore(STORE).clear();
      tx.objectStore(META).clear();
      await done(tx);
    } catch { /* fall through */ }
  }
  try { localStorage.removeItem(LS_KEY); } catch { /* blocked */ }
  emit({ cleared: true });
}

// ------------------------------------------------------------------ backups

/** A snapshot kept before a data migration (newest few are kept). */
export async function saveBackup(id: string, data: unknown): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  try {
    const tx = db.transaction(BACKUPS, 'readwrite');
    tx.objectStore(BACKUPS).put({ id, at: Date.now(), data });
    await done(tx);
    const all = await request(db.transaction(BACKUPS, 'readonly').objectStore(BACKUPS).getAllKeys());
    if (all.length > 3) {
      const rows = await request(db.transaction(BACKUPS, 'readonly').objectStore(BACKUPS).getAll());
      const old = rows.sort((a: any, b: any) => a.at - b.at).slice(0, rows.length - 3);
      const prune = db.transaction(BACKUPS, 'readwrite');
      old.forEach((r: any) => prune.objectStore(BACKUPS).delete(r.id));
      await done(prune);
    }
    return true;
  } catch {
    return false;
  }
}

export async function listBackups(): Promise<{ id: string; at: number; data: unknown }[]> {
  const db = await openDb();
  if (!db) return [];
  try { return await request(db.transaction(BACKUPS, 'readonly').objectStore(BACKUPS).getAll()); } catch { return []; }
}

/** Replaces the data of each backup for which `change` returns something (null leaves it). */
export async function rewriteBackups(change: (data: unknown) => unknown | null): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const tx = db.transaction(BACKUPS, 'readwrite');
  const store = tx.objectStore(BACKUPS);
  for (const row of await request(store.getAll()) as { id: string; at: number; data: unknown }[]) {
    const data = change(row.data);
    if (data !== null) store.put({ ...row, data });
  }
  await done(tx);
}

/** For tests: forget the open database and the in-memory papers. */
export const resetLocalHistoryForTests = () => {
  dbPromise?.then(db => db?.close()).catch(() => {});
  dbPromise = null;
  lru.clear();
  listeners.clear();
};
