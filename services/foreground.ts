/**
 * Foreground work the student is waiting for (a translation they just asked
 * for) goes ahead of background work (the rest of the paper being written).
 * While any foreground job runs, the question stream starts no new batches;
 * batches already in flight finish, and the queue resumes the moment the
 * foreground work is done.
 */

let active = 0;
const idle = new Set<() => void>();

/** True while the student is waiting on foreground work. */
export const foregroundBusy = () => active > 0;

/** Calls `fn` once, when no foreground work is left (at once if none is running). Returns an unsubscribe. */
export function whenForegroundIdle(fn: () => void): () => void {
  if (!active) { fn(); return () => {}; }
  idle.add(fn);
  return () => { idle.delete(fn); };
}

/** Runs `work` as foreground work: background batches wait until it settles. */
export async function inForeground<T>(work: () => Promise<T>): Promise<T> {
  active++;
  try {
    return await work();
  } finally {
    active--;
    if (!active) {
      const waiting = [...idle];
      idle.clear();
      waiting.forEach(fn => { try { fn(); } catch { /* a listener's failure isn't ours */ } });
    }
  }
}

export const resetForegroundForTests = () => { active = 0; idle.clear(); };
