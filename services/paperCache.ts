/**
 * Every generated paper (mock test or practice set) is kept on the device as
 * it is being written, batch by batch, so it is never generated twice:
 *
 * - Opening the same mock test or practice topic again offers the saved paper,
 *   which opens at once with no AI request ("Generate new paper" is the only
 *   way to spend AI calls on a new one).
 * - A paper left half-way keeps its answers, flags and time; it resumes there.
 * - "Retake" on the result screen reopens the same questions.
 * - Questions written before the app was closed are kept; only the missing
 *   ones are written when the paper is opened again.
 *
 * IndexedDB (its own database, so the history store is untouched), with a
 * small localStorage fallback. The newest 30 papers are kept, plus the newest
 * 20 written ahead and not opened yet. Every change is announced
 * (onCachedPaperChange), so the cloud backup can copy just that paper.
 */
import type { Question, UserPreferences } from '../types';
import type { PlanSection } from './examPlan';
import type { ExamProgressState } from '../components/exam/ExamPaperView';

export interface CachedPaper {
  id: string;
  /** Same exam, class, language, subject, state, mode and topic. */
  key: string;
  title: string;
  mode: 'mock' | 'practice';
  sections: PlanSection[];
  durationSeconds: number;
  questions: Question[];
  /** Every planned question has been written. */
  complete: boolean;
  createdAt: number;
  updatedAt: number;
  /** Set while a paper is part-way done (cleared when it is submitted). */
  progress?: ExamProgressState;
  /** How many times it was submitted. */
  attempts: number;
  /** Written ahead of time and not opened yet (services/paperPrep). */
  prepared?: boolean;
}

const DB = 'eduquest-papercache';
const STORE = 'papers';
const LS_KEY = 'eq_paper_cache_v1';
const MAX = 30;
/** Papers written ahead are kept on top of those: several courses, five sets each. */
const MAX_PREPARED = 20;

export const paperKey = (prefs: Pick<UserPreferences, 'examType' | 'className' | 'language' | 'subject' | 'state'>, mode: 'mock' | 'practice', topicId?: string) =>
  [prefs.examType, prefs.className, prefs.language, prefs.subject, prefs.state, mode, mode === 'practice' ? topicId : '']
    .map(v => String(v || '').trim().toLowerCase()).join('|');

let dbPromise: Promise<IDBDatabase | null> | null = null;
const openDb = (): Promise<IDBDatabase | null> => {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('key', 'key', { unique: false });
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

const memory = new Map<string, CachedPaper>();

const lsAll = (): CachedPaper[] => {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; }
};
const lsWrite = (list: CachedPaper[]) => {
  // localStorage is small: keep 10 papers there.
  try { localStorage.setItem(LS_KEY, JSON.stringify(list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10))); } catch { /* full */ }
};

async function all(): Promise<CachedPaper[]> {
  const db = await openDb();
  if (!db) return [...memory.values(), ...lsAll().filter(p => !memory.has(p.id))];
  return new Promise(resolve => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result || []) as CachedPaper[]);
      req.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
}

export type PaperChange = { id: string; kind: 'saved' | 'removed'; paper?: CachedPaper };
const changeListeners = new Set<(c: PaperChange) => void>();
/** Papers saved or removed on this device (not those a sync brings in). */
export function onCachedPaperChange(fn: (c: PaperChange) => void): () => void {
  changeListeners.add(fn);
  return () => { changeListeners.delete(fn); };
}
const announce = (c: PaperChange) => changeListeners.forEach(fn => { try { fn(c); } catch { /* a listener's failure isn't ours */ } });

export async function savePaper(paper: CachedPaper, opts: { silent?: boolean } = {}): Promise<void> {
  memory.set(paper.id, paper);
  if (!opts.silent) announce({ id: paper.id, kind: 'saved', paper });
  const db = await openDb();
  if (!db) { lsWrite([paper, ...lsAll().filter(p => p.id !== paper.id)]); return; }
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(paper);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch { resolve(); }
  });
  prune().catch(() => {});
}

// Runs after a save; reads the full list only when there are too many papers
// (progress saves during a test happen every few answers and must stay cheap).
async function prune() {
  const db = await openDb();
  if (!db) return;
  const count = await new Promise<number>(resolve => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => resolve(0);
    } catch { resolve(0); }
  });
  if (count <= MAX + MAX_PREPARED) return;
  const list = (await all()).sort((a, b) => b.updatedAt - a.updatedAt);
  const drop = [...list.filter(p => !p.prepared).slice(MAX), ...list.filter(p => p.prepared).slice(MAX_PREPARED)];
  const tx = db.transaction(STORE, 'readwrite');
  drop.forEach(p => { tx.objectStore(STORE).delete(p.id); memory.delete(p.id); });
  drop.forEach(p => announce({ id: p.id, kind: 'removed' }));
}

export async function getPaper(id: string): Promise<CachedPaper | null> {
  if (memory.has(id)) return memory.get(id)!;
  const db = await openDb();
  if (!db) return (await all()).find(p => p.id === id) || null;
  return new Promise(resolve => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      req.onsuccess = () => resolve((req.result as CachedPaper) || null);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

/** Every saved paper (for the on-device durable copy; background only). */
export const allCachedPapers = () => all();

/** Ids only: cheap, no paper is read. null when the store can't be read (never treat that as "no papers"). */
export async function cachedPaperIds(): Promise<string[] | null> {
  const db = await openDb();
  if (!db) return (await all()).map(p => p.id);
  return new Promise(resolve => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys();
      req.onsuccess = () => resolve((req.result || []).map(String));
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

const sameName = (a?: string, b?: string) => (a || '').replace(/\s+/g, ' ').trim().toLowerCase() === (b || '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Every practice paper of this exam setup, newest first. */
export async function practicePapers(prefs: Parameters<typeof paperKey>[0]): Promise<CachedPaper[]> {
  const prefix = paperKey(prefs, 'practice', '');
  const db = await openDb();
  const list = db && typeof IDBKeyRange !== 'undefined'
    ? await new Promise<CachedPaper[]>(resolve => {
      try {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).index('key').getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
        req.onsuccess = () => resolve((req.result || []) as CachedPaper[]);
        req.onerror = () => resolve([]);
      } catch { resolve([]); }
    })
    : await all();
  return list.filter(p => p.key.startsWith(prefix) && Array.isArray(p.questions) && p.questions.length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * The papers of one topic, by its name: topic ids repeat and change when the
 * syllabus is researched again, and an id alone could open another topic's paper.
 */
export function papersOfTopic(papers: CachedPaper[], topic: { name: string }): { saved: CachedPaper | null; ready: CachedPaper[] } {
  const own = papers.filter(p => sameName(p.title, topic.name));
  return { saved: own.find(p => !p.prepared) || null, ready: own.filter(p => p.prepared) };
}

/** Papers with questions for this exam setup (and topic, for practice), newest first. */
async function papersFor(key: string): Promise<CachedPaper[]> {
  const db = await openDb();
  const forKey = db
    ? await new Promise<CachedPaper[]>(resolve => {
      try {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).index('key').getAll(key);
        req.onsuccess = () => resolve((req.result || []) as CachedPaper[]);
        req.onerror = () => resolve([]);
      } catch { resolve([]); }
    })
    : await all();
  const list = forKey.filter(p => p.key === key && Array.isArray(p.questions) && p.questions.length > 0);
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** The most recent paper the student opened for this exam setup (and topic, for practice). */
export const latestPaper = async (key: string): Promise<CachedPaper | null> => (await papersFor(key)).find(p => !p.prepared) || null;

/** A paper written ahead and not opened yet. */
export const preparedPaper = async (key: string): Promise<CachedPaper | null> => (await papersFor(key)).find(p => p.prepared) || null;

/** The newest finished paper of this exam, whatever its topic: something to do when no AI model answers. */
export const anySavedPaper = async (prefs: Parameters<typeof paperKey>[0]): Promise<CachedPaper | null> => {
  const exam = paperKey(prefs, 'mock').replace(/mock\|$/, '');
  return (await all()).filter(p => p.key.startsWith(exam) && p.complete && p.questions?.length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
};

export async function deletePaper(id: string, opts: { silent?: boolean } = {}): Promise<void> {
  memory.delete(id);
  if (!opts.silent) announce({ id, kind: 'removed' });
  const db = await openDb();
  if (!db) { lsWrite(lsAll().filter(p => p.id !== id)); return; }
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch { resolve(); }
  });
}

/** Questions a section still needs, given what is already saved. */
export const missingBySection = (sections: PlanSection[], questions: Question[]) =>
  sections.map(s => ({ section: s.name, count: Math.max(0, s.planned - questions.filter(q => (q.section || '') === s.name).length) }))
    .filter(m => m.count > 0);

/** For tests. */
export const resetPaperCacheForTests = () => { memory.clear(); dbPromise = Promise.resolve(null); try { localStorage.removeItem(LS_KEY); } catch { /* */ } };
