/**
 * "Clear temporary cache": removes only what the app can build again
 * (syllabus and translation caches, model lists, web caches of app files).
 * Saved tests, generated papers, notes, study plans, mistakes, courses, the
 * Lens session and AI keys are kept: they are not in this list.
 */
import { TEMP_KEYS } from './keys';

export interface ClearResult { keys: number; bytes: number }

export async function clearTemporaryCache(): Promise<ClearResult> {
  let keys = 0;
  let bytes = 0;
  for (const k of TEMP_KEYS) {
    const v = localStorage.getItem(k);
    if (v === null) continue;
    bytes += v.length * 2;
    try { localStorage.removeItem(k); keys++; } catch { /* blocked */ }
  }
  // Web only: Cache Storage holds copies of app files, never user data.
  try {
    if (typeof caches !== 'undefined') {
      for (const name of await caches.keys()) {
        if (/^(eduquest-v\d+|workbox-precache|vite-)/.test(name)) await caches.delete(name);
      }
    }
  } catch { /* not available */ }
  return { keys, bytes };
}

/** Size of what clearTemporaryCache would remove, for the Settings row. */
export const temporaryCacheBytes = (): number =>
  TEMP_KEYS.reduce((n, k) => n + (localStorage.getItem(k)?.length || 0) * 2, 0);
