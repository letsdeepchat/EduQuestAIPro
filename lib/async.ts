/**
 * Small async building blocks used across the app (engineering standard
 * 1.0.24): bounded concurrency, abortable waits, exponential backoff with
 * jitter, per-request timeouts and a requests-per-minute pacer.
 */

/** Waits `ms`, or less if the signal aborts (resolves either way, never throws). */
export const sleep = (ms: number, signal?: AbortSignal): Promise<void> => new Promise(resolve => {
  if (ms <= 0 || signal?.aborted) { resolve(); return; }
  const done = () => { clearTimeout(t); signal?.removeEventListener('abort', done); resolve(); };
  const t = setTimeout(done, ms);
  signal?.addEventListener('abort', done, { once: true });
});

/**
 * Exponential backoff with jitter: base * 2^attempt plus a random part of up
 * to one base, capped. attempt starts at 0.
 */
export const backoffDelay = (attempt: number, base = 1000, cap = 30000, random: () => number = Math.random): number =>
  Math.min(cap, base * 2 ** Math.max(0, attempt) + Math.floor(random() * base));

export type Settled<R> = { status: 'fulfilled'; value: R } | { status: 'rejected'; reason: unknown };

/**
 * Runs fn over items with at most `limit` running at once, in order of start.
 * Like Promise.allSettled: one failure never cancels the others, and every
 * result comes back in the input order.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<Settled<R>[]> {
  const out: Settled<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { status: 'fulfilled', value: await fn(items[i], i) };
      } catch (reason) {
        out[i] = { status: 'rejected', reason };
      }
    }
  };
  const n = Math.max(1, Math.min(Math.floor(limit) || 1, items.length));
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

/**
 * A concurrency gate: run(fn) starts fn at once while fewer than `limit` are
 * running, otherwise when one finishes (first come, first served).
 */
export function createLimiter(limit: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  const next = () => { if (active < Math.max(1, limit) && queue.length) { active++; queue.shift()!(); } };
  return {
    run<R>(fn: () => Promise<R>): Promise<R> {
      return new Promise<R>((resolve, reject) => {
        queue.push(() => { fn().then(resolve, reject).finally(() => { active--; next(); }); });
        next();
      });
    },
    get active() { return active; },
    get waiting() { return queue.length; },
  };
}

/** Splits a list into chunks of `size`. */
export const chunk = <T>(items: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  const n = Math.max(1, Math.floor(size));
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
};

/**
 * A signal that aborts after `ms`, or when `parent` aborts, whichever comes
 * first. `dispose` clears the timer and the parent listener; call it in a
 * finally block. (AbortSignal.timeout/any are used where the WebView has them.)
 */
export function timeoutSignal(ms: number, parent?: AbortSignal): { signal: AbortSignal; dispose: () => void; timedOut: () => boolean } {
  const ctl = new AbortController();
  let expired = false;
  const timer = setTimeout(() => { expired = true; ctl.abort(new DOMException(`Timed out after ${ms} ms`, 'TimeoutError')); }, ms);
  const onParent = () => ctl.abort(parent?.reason);
  if (parent?.aborted) ctl.abort(parent.reason);
  else parent?.addEventListener('abort', onParent, { once: true });
  return {
    signal: ctl.signal,
    dispose: () => { clearTimeout(timer); parent?.removeEventListener('abort', onParent); },
    timedOut: () => expired,
  };
}

/** Default time limit for a plain network request (not an AI generation). */
export const NETWORK_TIMEOUT_MS = 30000;

/** fetch with a per-request timeout; the caller's signal still cancels it. */
export async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, ms = NETWORK_TIMEOUT_MS): Promise<Response> {
  const t = timeoutSignal(ms, init.signal || undefined);
  try {
    return await fetch(input, { ...init, signal: t.signal });
  } catch (err: any) {
    if (t.timedOut()) throw Object.assign(new Error(`The request did not finish within ${Math.round(ms / 1000)} seconds.`), { name: 'TimeoutError', status: 504 });
    throw err;
  } finally {
    t.dispose();
  }
}

/**
 * Requests-per-minute pacer: a sliding one-minute window per scope. acquire()
 * resolves at once while the scope is under its limit, otherwise when the
 * oldest request in the window leaves it. Calls queue in order.
 */
export class RpmPacer {
  private windows = new Map<string, number[]>();
  private tails = new Map<string, Promise<void>>();
  constructor(private now: () => number = () => Date.now(), private wait: (ms: number, s?: AbortSignal) => Promise<void> = sleep) {}

  /** How long the next request in this scope would wait (ms). */
  delayFor(scope: string, rpm: number): number {
    if (!(rpm > 0)) return 0;
    const t = this.now();
    const w = (this.windows.get(scope) || []).filter(x => t - x < 60000);
    this.windows.set(scope, w);
    return w.length < rpm ? 0 : 60000 - (t - w[w.length - rpm]) + 5;
  }

  acquire(scope: string, rpm: number, signal?: AbortSignal): Promise<void> {
    if (!(rpm > 0)) return Promise.resolve();
    const prev = this.tails.get(scope) || Promise.resolve();
    const mine = prev.then(async () => {
      for (let d = this.delayFor(scope, rpm); d > 0 && !signal?.aborted; d = this.delayFor(scope, rpm)) await this.wait(d, signal);
      if (!signal?.aborted) this.windows.get(scope)!.push(this.now());
    });
    const tail = mine.catch(() => {});
    this.tails.set(scope, tail);
    tail.then(() => { if (this.tails.get(scope) === tail) this.tails.delete(scope); });
    return mine;
  }

  /** Requests started in the last minute (for tests and diagnostics). */
  used(scope: string): number { return (this.windows.get(scope) || []).filter(x => this.now() - x < 60000).length; }
  reset() { this.windows.clear(); this.tails.clear(); }
}

/**
 * Waits for `work` at most `ms`: then rejects with `message`, or with an
 * AbortError as soon as the signal aborts. The caller stops the work itself.
 */
export function withLimit<T>(work: Promise<T>, ms: number, message: string, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => { end(); reject(new DOMException('Cancelled', 'AbortError')); };
    const timer = setTimeout(() => { end(); reject(new Error(message)); }, ms);
    const end = () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); };
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    work.then(v => { end(); resolve(v); }, e => { end(); reject(e); });
  });
}
