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

/** The fields the history screen and review need; Firestore papers fit too. */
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
  questions: Question[];
  userAnswers: (number | null)[];
  createdAt: string;
  marked?: string[];
}

const DB_NAME = 'eduquest-local';
const STORE = 'papers';
const MAX_PAPERS = 200;
const LS_KEY = 'edu_quest_papers';
const LS_MAX = 25;

let dbPromise: Promise<IDBDatabase | null> | null = null;

const openDb = (): Promise<IDBDatabase | null> => {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('timestamp', 'timestamp');
      };
      req.onsuccess = () => resolve(req.result);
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

const newestFirst = (a: LocalExamPaper, b: LocalExamPaper) => b.timestamp - a.timestamp;

/** All saved papers, newest first. */
export async function listLocalPapers(): Promise<LocalExamPaper[]> {
  const db = await openDb();
  if (!db) return readLs().filter(isPaper).sort(newestFirst);
  try {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    const list = await new Promise<any[]>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return list.filter(isPaper).sort(newestFirst);
  } catch {
    return readLs().filter(isPaper).sort(newestFirst);
  }
}

/** Saves a paper; the oldest ones are removed beyond the limit. */
export async function saveLocalPaper(paper: LocalExamPaper): Promise<void> {
  const db = await openDb();
  if (!db) {
    writeLs([paper, ...readLs().filter(p => p.id !== paper.id)].sort(newestFirst));
    return;
  }
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(paper);
    await done(tx);
    const all = await listLocalPapers();
    if (all.length > MAX_PAPERS) {
      const prune = db.transaction(STORE, 'readwrite');
      all.slice(MAX_PAPERS).forEach(p => prune.objectStore(STORE).delete(p.id));
      await done(prune);
    }
  } catch {
    writeLs([paper, ...readLs().filter(p => p.id !== paper.id)].sort(newestFirst));
  }
}

export async function deleteLocalPaper(id: string): Promise<void> {
  const db = await openDb();
  if (db) {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      await done(tx);
    } catch { /* fall through to localStorage */ }
  }
  writeLs(readLs().filter(p => p.id !== id));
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

/** Removes every saved paper (another account signed in on this device). */
export async function clearLocalPapers(): Promise<void> {
  const db = await openDb();
  if (db) {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      await done(tx);
    } catch { /* fall through */ }
  }
  try { localStorage.removeItem(LS_KEY); } catch { /* blocked */ }
}

/** For tests: forget the open database. */
export const resetLocalHistoryForTests = () => { dbPromise = null; };
