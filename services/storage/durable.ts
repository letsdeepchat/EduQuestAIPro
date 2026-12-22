/**
 * A durable copy of the student's data in the app's own files
 * (Android: files/userdata, written atomically on a background thread).
 *
 * WebView storage (localStorage, IndexedDB) already survives app updates,
 * since an update never clears an app's internal storage. This copy is the
 * second line: if WebView data is ever lost (a WebView reset, a storage
 * eviction), the next start puts back whatever is missing. It never
 * overwrites anything that is still there.
 *
 * Copied: every app localStorage key except caches, the saved papers in
 * History, and the generated papers kept for reopening. Only what changed
 * since the last copy is written (a small hash index in localStorage).
 */
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from '../../lib/native';
import { AI_KEYS_KEY, DURABLE_INDEX_KEY, isDurableKey } from './keys';
import { getLocalPaper, listPaperSummaries, onPaperChange, saveLocalPaper, type LocalExamPaper } from '../localHistory';
import { allCachedPapers, getPaper, savePaper, type CachedPaper } from '../paperCache';

interface DurableStorePlugin {
  putMany(o: { entries: Record<string, string> }): Promise<{ written: number }>;
  getMany(o: { keys: string[] }): Promise<{ entries: Record<string, string | null> }>;
  keys(o: { prefix?: string }): Promise<{ keys: string[] }>;
  removeMany(o: { keys: string[] }): Promise<{ removed: number }>;
  info(): Promise<{ count: number; bytes: number }>;
}

const Durable = registerPlugin<DurableStorePlugin>('DurableStore');

/** True inside the Android app, whose shell implements DurableStore. */
export const hasDurableStore = (): boolean => {
  if (!isNativeApp()) return false;
  try {
    return !!((window as any).Capacitor?.PluginHeaders as { name: string }[] | undefined)?.some(h => h.name === 'DurableStore');
  } catch {
    return false;
  }
};

/** For tests: a fake store standing in for the native one. */
let override: DurableStorePlugin | null = null;
export const setDurableStoreForTests = (store: DurableStorePlugin | null) => { override = store; };
const store = (): DurableStorePlugin | null => override || (hasDurableStore() ? Durable : null);

interface DurableIndex {
  v: 1;
  /** localStorage key -> hash of the copied value. */
  ls: Record<string, string>;
  /** History paper id -> its timestamp. */
  papers: Record<string, number>;
  /** Generated paper id -> its updatedAt. */
  cache: Record<string, number>;
  /** The copy no longer holds the AI keys. */
  noKeys?: boolean;
}

const emptyIndex = (): DurableIndex => ({ v: 1, ls: {}, papers: {}, cache: {} });
const readIndex = (): DurableIndex | null => {
  try {
    const raw = localStorage.getItem(DURABLE_INDEX_KEY);
    const ix = raw ? JSON.parse(raw) : null;
    return ix && ix.v === 1 && ix.ls && ix.papers && ix.cache ? ix : null;
  } catch {
    return null;
  }
};
const writeIndex = (ix: DurableIndex) => { try { localStorage.setItem(DURABLE_INDEX_KEY, JSON.stringify(ix)); } catch { /* full: next pass copies again */ } };

/** FNV-1a, 32-bit, plus the length: enough to tell a changed value. */
export const hashOf = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${(h >>> 0).toString(36)}.${s.length.toString(36)}`;
};

const LS = 'ls:';
const PAPER = 'paper:';
const CACHE = 'cache:';
/** Bytes per bridge call. */
const CHUNK = 900_000;

async function putAll(s: DurableStorePlugin, entries: [string, string][]) {
  let batch: Record<string, string> = {};
  let size = 0;
  for (const [k, v] of entries) {
    if (size + v.length > CHUNK && size > 0) { await s.putMany({ entries: batch }); batch = {}; size = 0; }
    batch[k] = v;
    size += v.length;
  }
  if (size > 0 || Object.keys(batch).length) await s.putMany({ entries: batch });
}

let running: Promise<MirrorResult> | null = null;
export interface MirrorResult { written: number; removed: number }

/**
 * Copies what changed since the last pass. `deep` also checks the generated
 * papers (read in full, so only when the app goes to the background).
 */
export function mirrorNow(opts: { deep?: boolean } = {}): Promise<MirrorResult> {
  if (running) return running;
  running = doMirror(!!opts.deep).finally(() => { running = null; });
  return running;
}

async function doMirror(deep: boolean): Promise<MirrorResult> {
  const s = store();
  if (!s) return { written: 0, removed: 0 };
  const ix = readIndex() || emptyIndex();
  const puts: [string, string][] = [];
  const removes: string[] = [];

  // localStorage
  const present = new Set<string>();
  // Versions up to 1.0.25 copied the AI keys too: that copy goes.
  if (!ix.noKeys) { if (!(AI_KEYS_KEY in ix.ls)) removes.push(LS + AI_KEYS_KEY); ix.noKeys = true; }
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !isDurableKey(k)) continue;
    present.add(k);
    const v = localStorage.getItem(k);
    if (v === null) continue;
    const h = hashOf(v);
    if (ix.ls[k] !== h) { puts.push([LS + k, v]); ix.ls[k] = h; }
  }
  // A key the app removed (a deleted course, a closed Lens session) is removed
  // from the copy too; only keys this copy has seen in this storage.
  Object.keys(ix.ls).forEach(k => { if (!present.has(k)) { removes.push(LS + k); delete ix.ls[k]; } });

  // History papers: the light index says what changed; only those are read.
  const summaries = await listPaperSummaries();
  const ids = new Set(summaries.map(p => p.id));
  for (const p of summaries) {
    if (ix.papers[p.id] === p.timestamp) continue;
    const full = await getLocalPaper(p.id, { cache: false });
    if (full) { puts.push([PAPER + p.id, JSON.stringify(full)]); ix.papers[p.id] = p.timestamp; }
  }
  Object.keys(ix.papers).forEach(id => { if (!ids.has(id)) { removes.push(PAPER + id); delete ix.papers[id]; } });

  if (deep) {
    const cached = await allCachedPapers();
    const cids = new Set(cached.map(p => p.id));
    for (const p of cached) {
      if (ix.cache[p.id] === p.updatedAt) continue;
      puts.push([CACHE + p.id, JSON.stringify(p)]);
      ix.cache[p.id] = p.updatedAt;
    }
    Object.keys(ix.cache).forEach(id => { if (!cids.has(id)) { removes.push(CACHE + id); delete ix.cache[id]; } });
  }

  if (puts.length) await putAll(s, puts);
  if (removes.length) await s.removeMany({ keys: removes });
  writeIndex(ix);
  return { written: puts.length, removed: removes.length };
}

export interface RestoreResult { keys: number; papers: number; cached: number }

/**
 * Puts back what is missing from WebView storage. Runs before the app draws,
 * and only when the copy's index is missing from localStorage (first start of
 * 1.0.20, or WebView data was lost): one quick call to list the copy.
 * Never overwrites a value that is present.
 */
export async function restoreIfNeeded(): Promise<RestoreResult> {
  const result: RestoreResult = { keys: 0, papers: 0, cached: 0 };
  const s = store();
  if (!s || readIndex()) return result;
  const { keys } = await s.keys({});
  if (!keys.length) return result;

  const lsKeys = keys.filter(k => k.startsWith(LS) && isDurableKey(k.slice(LS.length)) && localStorage.getItem(k.slice(LS.length)) === null);
  if (lsKeys.length) {
    const { entries } = await s.getMany({ keys: lsKeys });
    for (const [k, v] of Object.entries(entries)) {
      if (v === null || v === undefined) continue;
      const key = k.slice(LS.length);
      if (localStorage.getItem(key) !== null) continue;
      try { localStorage.setItem(key, v); result.keys++; } catch { /* full */ }
    }
  }

  const have = new Set((await listPaperSummaries()).map(p => p.id));
  const paperKeys = keys.filter(k => k.startsWith(PAPER) && !have.has(k.slice(PAPER.length)));
  for (let i = 0; i < paperKeys.length; i += 20) {
    const { entries } = await s.getMany({ keys: paperKeys.slice(i, i + 20) });
    for (const v of Object.values(entries)) {
      try {
        const p = v ? JSON.parse(v) as LocalExamPaper : null;
        if (p?.id && Array.isArray(p.questions)) { await saveLocalPaper(p, { silent: true }); result.papers++; }
      } catch { /* a damaged copy is skipped */ }
    }
  }

  const cacheKeys = keys.filter(k => k.startsWith(CACHE));
  for (let i = 0; i < cacheKeys.length; i += 10) {
    const { entries } = await s.getMany({ keys: cacheKeys.slice(i, i + 10) });
    for (const v of Object.values(entries)) {
      try {
        const p = v ? JSON.parse(v) as CachedPaper : null;
        if (p?.id && Array.isArray(p.questions) && !(await getPaper(p.id))) { await savePaper(p); result.cached++; }
      } catch { /* skipped */ }
    }
  }
  return result;
}

let started = false;
/**
 * Keeps the copy current: after start (idle), on every saved or deleted paper,
 * and when the app goes to the background.
 */
export function startDurableMirror(whenIdle: (fn: () => void, timeout?: number) => () => void): () => void {
  if (started || !store()) return () => {};
  started = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = (deep = false) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; mirrorNow({ deep }).catch(() => {}); }, 1500);
  };
  const cancelIdle = whenIdle(() => { mirrorNow({ deep: true }).catch(() => {}); }, 5000);
  const offPapers = onPaperChange(() => soon());
  const onHidden = () => { if (document.visibilityState === 'hidden') mirrorNow({ deep: true }).catch(() => {}); };
  document.addEventListener('visibilitychange', onHidden);
  return () => {
    started = false;
    cancelIdle();
    offPapers();
    if (timer) clearTimeout(timer);
    document.removeEventListener('visibilitychange', onHidden);
  };
}

export const durableInfo = async () => { const s = store(); return s ? s.info() : null; };
