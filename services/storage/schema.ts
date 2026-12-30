/**
 * Versioned, forward-only migrations of the data on this device.
 *
 * - `eq_schema_version` says which migrations have run; it is never tied to
 *   the app's version string.
 * - Before the first migration on a device that has data, a snapshot of the
 *   app's localStorage is kept (IndexedDB `backups`, newest 3).
 * - Each step is idempotent and only adds or fills in: no step deletes the
 *   student's data. Readers stay tolerant of older shapes anyway, so the app
 *   works while a migration is still running.
 * - Runs after the first screen is drawn, never in the way of start-up.
 */
import { AI_KEYS_KEY, LENS_LAST_KEY, SCHEMA_KEY, isAppKey, isTempKey } from './keys';
import { loadAttemptHistoryFromStorage, loadTopicProgressFromStorage, saveTopicProgressToStorage } from '../storageService';
import { upgradeProgress } from '../study/progression';
import { listPaperSummaries, rewriteBackups, saveBackup, saveLocalPaper, type LocalExamPaper } from '../localHistory';

export const CURRENT_SCHEMA_VERSION = 4;

const LEGACY_PAPERS_KEY = 'edu_quest_papers';

export const readSchemaVersion = (): number => {
  const v = Number(localStorage.getItem(SCHEMA_KEY));
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
};

interface Migration { to: number; what: string; run: () => Promise<void> | void }

export const MIGRATIONS: Migration[] = [
  {
    to: 1,
    what: 'Baseline: data written by 1.0.19 and earlier is version 1',
    run: () => {},
  },
  {
    to: 2,
    what: 'Papers get a light index; papers kept in localStorage move into IndexedDB; Lens session tidied',
    run: async () => {
      // Opening the database runs its v1 -> v2 upgrade, which builds the light
      // index inside the upgrade transaction.
      const have = new Set((await listPaperSummaries()).map(p => p.id));
      // Papers saved when IndexedDB was unavailable: copy them in (the
      // localStorage copy stays as it is).
      try {
        const legacy = JSON.parse(localStorage.getItem(LEGACY_PAPERS_KEY) || '[]');
        if (Array.isArray(legacy)) {
          for (const p of legacy as LocalExamPaper[]) {
            if (p && typeof p.id === 'string' && Array.isArray(p.questions) && !have.has(p.id)) await saveLocalPaper(p, { silent: true });
          }
        }
      } catch { /* damaged list: left as it is */ }
      // Lens sessions from 1.0.18 could miss fields that 1.0.19 added.
      try {
        const raw = localStorage.getItem(LENS_LAST_KEY);
        const s = raw ? JSON.parse(raw) : null;
        if (s && Array.isArray(s.items)) {
          const items = s.items.map((it: any, i: number) => ({ ...it, id: it?.id ?? `q${i + 1}`, status: it?.status || (it?.solution ? 'done' : 'pending') }));
          localStorage.setItem(LENS_LAST_KEY, JSON.stringify({ ...s, items, warnings: Array.isArray(s.warnings) ? s.warnings : [] }));
        }
      } catch { /* left as it is */ }
    },
  },
  {
    to: 3,
    what: 'AI keys are taken out of the backups made before earlier migrations',
    // The keys themselves are untouched: they stay in localStorage or the encrypted store.
    run: () => rewriteBackups(data => {
      const ls = (data as { localStorage?: Record<string, string> } | null)?.localStorage;
      if (!ls || !(AI_KEYS_KEY in ls)) return null;
      const { [AI_KEYS_KEY]: _secret, ...rest } = ls;
      return { ...(data as object), localStorage: rest };
    }),
  },
  {
    to: 4,
    what: 'Topic progress gets the topic name and exam, from the attempt history',
    run: () => {
      const { progress } = loadTopicProgressFromStorage();
      if (progress.some(p => !p.topicName)) saveTopicProgressToStorage(upgradeProgress(progress, loadAttemptHistoryFromStorage()));
    },
  },
];

/** The app's own localStorage keys and values; caches and the AI keys left out. */
export const snapshotLocalStorage = (): Record<string, string> => {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !isAppKey(k) || isTempKey(k) || k === AI_KEYS_KEY) continue;
    const v = localStorage.getItem(k);
    if (v !== null) out[k] = v;
  }
  return out;
};

/**
 * Puts back the values a failed step changed. Keys that appeared meanwhile
 * are left alone (they may be new data the student saved during the step),
 * so a rollback never deletes anything.
 */
export const rollbackLocalStorage = (before: Record<string, string>): number => {
  let n = 0;
  for (const [k, v] of Object.entries(before)) {
    try {
      if (localStorage.getItem(k) !== v) { localStorage.setItem(k, v); n++; }
    } catch { /* storage blocked: the backup in IndexedDB still has it */ }
  }
  return n;
};

export interface MigrationReport { from: number; to: number; ran: string[]; backup: boolean }

let running: Promise<MigrationReport> | null = null;

/** Runs every migration this device hasn't had, in order. */
export function runMigrations(): Promise<MigrationReport> {
  if (!running) running = doRun().finally(() => { running = null; });
  return running;
}

async function doRun(): Promise<MigrationReport> {
  const from = readSchemaVersion();
  const report: MigrationReport = { from, to: from, ran: [], backup: false };
  if (from >= CURRENT_SCHEMA_VERSION) return report;
  const snapshot = snapshotLocalStorage();
  const hasData = Object.keys(snapshot).some(k => k !== SCHEMA_KEY);
  if (hasData) report.backup = await saveBackup(`before-v${CURRENT_SCHEMA_VERSION}-${Date.now()}`, { from, localStorage: snapshot });
  for (const m of MIGRATIONS) {
    if (m.to <= from) continue;
    // Each step is all-or-nothing for the values it changes: if it fails, the
    // keys it changed get their old values back and the version stays put.
    const before = snapshotLocalStorage();
    try {
      await m.run();
    } catch (err) {
      const rolledBack = rollbackLocalStorage(before);
      // Stop here; the next start tries again from this step.
      console.warn(`Data migration to v${m.to} failed; ${rolledBack} changed value(s) restored`, err);
      break;
    }
    try { localStorage.setItem(SCHEMA_KEY, String(m.to)); } catch { /* blocked */ }
    report.to = m.to;
    report.ran.push(m.what);
  }
  return report;
}
