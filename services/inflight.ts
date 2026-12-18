/**
 * Identical AI requests made while one is already running share it: a double
 * tap, or two screens asking for the same syllabus at once, costs one call.
 * Only requests with the same content are shared, and only while running;
 * the result is not kept (callers have their own caches for that).
 */
const running = new Map<string, { promise: Promise<unknown>; signal?: AbortSignal }>();
let shared = 0;

export function shareInFlight<T>(key: string, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const hit = running.get(key);
  // A request being cancelled is not joined: the new caller starts its own.
  if (hit && !hit.signal?.aborted) { shared++; return hit.promise as Promise<T>; }
  const promise = run();
  const entry = { promise, signal };
  running.set(key, entry);
  const clear = () => { if (running.get(key) === entry) running.delete(key); };
  promise.then(clear, clear);
  return promise;
}

/** A short, stable key for a request's content. */
export function requestKey(...parts: unknown[]): string {
  const s = JSON.stringify(parts);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}:${s.length}`;
}

/** For tests and diagnostics. */
export const inFlightStats = () => ({ running: running.size, shared });
export const resetInFlightForTests = () => { running.clear(); shared = 0; };
