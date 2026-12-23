/**
 * The Lens session that is open (or running): kept outside React so solving
 * carries on when the student switches tabs, and the last result is still
 * there when they come back. The last finished session is also saved on the
 * device (solutions only, no images).
 */
import type { UserPreferences } from '../types';
import { formatError } from './aiService';
import type { Attachment } from './fileReader';
import { holdScreenOn } from '../lib/wakeLock';
import { imageToPart } from './fileReader';
import { LENS_LAST_KEY } from './storage/keys';
import { itemsFromText, readAttachments, solveImage, solveItems, type LensItem } from './lens';

export type LensPhase = 'reading' | 'splitting' | 'solving' | 'done' | 'stopped' | 'error';

export interface LensSession {
  id: string;
  title: string;
  items: LensItem[];
  phase: LensPhase;
  /** What is happening now ("Reading page 3 of 12…"). */
  message?: string;
  error?: string;
  warnings: string[];
  startedAt: number;
}

let session: LensSession | null = null;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();
let version = 0;

const emit = () => { version++; listeners.forEach(fn => { try { fn(); } catch { /* */ } }); };
export const subscribeLens = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const lensVersion = () => version;

export function getLensSession(): LensSession | null {
  if (session) return session;
  try {
    const saved = JSON.parse(localStorage.getItem(LENS_LAST_KEY) || 'null');
    if (saved && Array.isArray(saved.items)) session = { ...saved, phase: saved.phase === 'done' ? 'done' : 'stopped' };
  } catch { /* none */ }
  return session;
}

const update = (patch: Partial<LensSession>) => {
  if (!session) return;
  session = { ...session, ...patch };
  emit();
};

const persist = () => {
  if (!session) return;
  try {
    const done = { ...session, items: session.items.map(i => (i.status === 'solving' ? { ...i, status: 'pending' as const } : i)) };
    localStorage.setItem(LENS_LAST_KEY, JSON.stringify(done));
  } catch { /* storage full: the session still shows until the app closes */ }
};

export const isLensRunning = () => !!session && (session.phase === 'reading' || session.phase === 'splitting' || session.phase === 'solving');

export function closeLensSession() {
  controller?.abort();
  controller = null;
  session = null;
  try { localStorage.removeItem(LENS_LAST_KEY); } catch { /* */ }
  emit();
}

export function stopLensSession() {
  controller?.abort();
  controller = null;
  if (session && isLensRunning()) update({ phase: 'stopped', message: undefined, items: session.items.map(i => (i.status === 'solving' ? { ...i, status: 'pending' } : i)) });
  persist();
}

/** Rapid double taps on the same start button run once (the second tap within this time is ignored). */
export const DOUBLE_TAP_MS = 1200;
let lastStart = { key: '', at: 0 };
const isDoubleTap = (key: string) => {
  const now = Date.now();
  const dup = key === lastStart.key && now - lastStart.at < DOUBLE_TAP_MS && isLensRunning();
  if (!dup) lastStart = { key, at: now };
  return dup;
};

const begin = (title: string, items: LensItem[] = [], phase: LensPhase = 'reading', message?: string) => {
  controller?.abort();
  controller = new AbortController();
  session = { id: `lens-${Date.now().toString(36)}`, title, items, phase, message, warnings: [], startedAt: Date.now() };
  emit();
  return controller.signal;
};

let persistTimer: ReturnType<typeof setTimeout> | null = null;
/** Saves the session soon (several solutions arriving together are written once). */
const persistSoon = () => {
  if (persistTimer) return;
  persistTimer = setTimeout(() => { persistTimer = null; persist(); }, 250);
};

const setItem = (item: LensItem) => {
  if (!session) return;
  const items = session.items.map(i => (i.n === item.n ? { ...item } : i));
  update({ items });
  // Each solution is kept on the device as soon as it arrives: reopening or
  // moving between questions never asks the AI again.
  if (item.status === 'done') persistSoon();
};

/** Runs (or resumes) solving of the session's unsolved items. */
async function runSolve(prefs: UserPreferences, signal: AbortSignal) {
  if (!session) return;
  const release = holdScreenOn();
  update({ phase: 'solving', message: undefined, error: undefined });
  const work = session.items.map(i => ({ ...i }));
  try {
    await solveItems(prefs, work, { signal, onUpdate: setItem });
    if (signal.aborted) return;
    update({ phase: 'done', message: undefined });
  } catch (err: any) {
    if (!signal.aborted) update({ phase: 'error', error: formatError(err) });
  } finally {
    release();
    persist();
  }
}

/** One photo or screenshot (camera or gallery): solved in one request. */
export async function startImageSolve(prefs: UserPreferences, blob: Blob, name = 'photo') {
  if (isDoubleTap(`image:${name}:${blob.size}`)) return;
  const signal = begin('Photo', [{ n: 1, source: '', status: 'solving' }], 'solving', 'Reading the question…');
  const release = holdScreenOn();
  try {
    const image = await imageToPart(blob, name);
    const solutions = await solveImage(prefs, image, signal);
    if (signal.aborted) return;
    update({
      title: solutions.length > 1 ? `Photo: ${solutions.length} questions` : solutions[0].topic || 'Photo',
      items: solutions.map((s, i) => ({ n: i + 1, source: s.question, status: 'done', solution: s })),
      phase: 'done',
      message: undefined,
    });
  } catch (err: any) {
    if (signal.aborted) return;
    update({ phase: 'error', message: undefined, error: formatError(err), items: [{ n: 1, source: '', status: 'failed', error: formatError(err) }] });
  } finally {
    release();
    persist();
  }
}

/** Several screenshots: each one is solved on its own (one or more questions each). */
export async function startImagesSolve(prefs: UserPreferences, atts: Attachment[]) {
  if (isDoubleTap(`images:${atts.map(a => `${a.name}:${a.file?.size ?? ''}`).join('|')}`)) return;
  const signal = begin(`${atts.length} screenshots`, atts.map((a, i) => ({ n: i + 1, source: a.name, status: 'pending' as const })), 'solving');
  const release = holdScreenOn();
  try {
    const out: LensItem[] = [];
    for (let i = 0; i < atts.length; i++) {
      if (signal.aborted) return;
      const waiting = atts.slice(i).map((a, j) => ({ n: out.length + j + 1, source: a.name, status: (j === 0 ? 'solving' : 'pending') as LensItem['status'] }));
      update({ message: `Solving screenshot ${i + 1} of ${atts.length}…`, items: [...out, ...waiting] });
      try {
        const sols = await solveImage(prefs, await imageToPart(atts[i].file, atts[i].name), signal);
        sols.forEach(s => out.push({ n: out.length + 1, source: s.question, status: 'done', solution: s }));
      } catch (err: any) {
        if (signal.aborted) return;
        out.push({ n: out.length + 1, source: atts[i].name, status: 'failed', error: formatError(err) });
      }
      const rest = atts.slice(i + 1).map((a, j) => ({ n: out.length + j + 1, source: a.name, status: 'pending' as const }));
      update({ items: [...out, ...rest] });
    }
    update({ phase: 'done', message: undefined });
  } finally {
    release();
    persist();
  }
}

/** Text (from a QR code, or typed): split into questions and solved. */
export async function startTextSolve(prefs: UserPreferences, text: string, title = 'Scanned text') {
  if (isDoubleTap(`text:${text.length}:${text.slice(0, 80)}`)) return;
  const signal = begin(title, [], 'splitting', 'Finding the questions…');
  try {
    const items = await itemsFromText(prefs, text, signal);
    if (signal.aborted) return;
    update({ items });
    await runSolve(prefs, signal);
  } catch (err: any) {
    if (!signal.aborted) update({ phase: 'error', error: formatError(err) });
  }
}

/** Question papers and documents (PDF, Word, slides, photos of pages): read, split, then solved in one request. */
export async function startPaperSolve(prefs: UserPreferences, atts: Attachment[]) {
  if (isDoubleTap(`paper:${atts.map(a => `${a.name}:${a.file?.size ?? ''}`).join('|')}`)) return;
  const title = atts.length === 1 ? atts[0].name : `${atts.length} files`;
  const signal = begin(title, [], 'reading', 'Reading your files…');
  try {
    const read = await readAttachments(prefs, atts, { signal, onProgress: p => update({ message: p.message }) });
    if (signal.aborted) return;
    if (!read.text.trim()) {
      update({ phase: 'error', message: undefined, warnings: read.warnings, error: read.warnings[0] || 'No text could be read from these files.' });
      persist();
      return;
    }
    update({ phase: 'splitting', message: 'Finding the questions…', warnings: read.warnings });
    const items = await itemsFromText(prefs, read.text, signal);
    if (signal.aborted) return;
    update({ items, message: undefined });
    persist();
    await runSolve(prefs, signal);
  } catch (err: any) {
    if (!signal.aborted) { update({ phase: 'error', message: undefined, error: formatError(err) }); persist(); }
  }
}

/** Retries the questions that failed (or were stopped). */
export async function resumeLensSession(prefs: UserPreferences) {
  if (!session || isLensRunning()) return;
  const items = session.items.map(i => (i.status === 'failed' ? { ...i, status: 'pending' as const, error: undefined } : i));
  controller = new AbortController();
  update({ items });
  await runSolve(prefs, controller.signal);
}

/** For tests. */
export const resetLensForTests = () => { controller?.abort(); controller = null; session = null; lastStart = { key: '', at: 0 }; emit(); };
