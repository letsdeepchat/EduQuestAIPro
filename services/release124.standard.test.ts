/**
 * 1.0.24: the engineering standard (bounded concurrency, timeouts that
 * cancel, backoff with jitter, RPM pacing, clean-up, safe migrations).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RpmPacer, backoffDelay, createLimiter, fetchWithTimeout, mapLimit, sleep, chunk } from '../lib/async';
import {
  AIAbortedError, AIFailoverError, AIRequestTimeoutError, FAILOVER_BACKOFF, RPM_LIMITS, chatComplete, resetKeyStates,
  resetPacingForTests, rpmLimit, withDeadline, withProviderFailover,
} from './aiService';
import { MIGRATIONS, readSchemaVersion, rollbackLocalStorage, runMigrations } from './storage/schema';
import { SCHEMA_KEY } from './storage/keys';
import type { AIKeyEntry, UserPreferences } from '../types';

const key = (provider: AIKeyEntry['provider'], k: string): AIKeyEntry => ({ provider, key: k, status: 'active', usageCount: 0 });
const prefs = (keys: AIKeyEntry[], primary: AIKeyEntry['provider'] = 'google'): UserPreferences => ({
  language: 'English', className: '12', examType: 'JEE',
  aiConfig: { provider: primary, model: 'primary-model' },
  apiKeys: keys, ignoreSystemKeys: true,
});
const httpError = (status: number, message = `HTTP ${status}`) => Object.assign(new Error(message), { status });

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('bounded concurrency', () => {
  it('mapLimit never runs more than the limit, keeps input order, and one failure cancels nothing', async () => {
    let active = 0, peak = 0;
    const res = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async n => {
      active++; peak = Math.max(peak, active);
      await sleep(5);
      active--;
      if (n === 4) throw new Error('four');
      return n * 10;
    });
    expect(peak).toBe(3);
    expect(res.map(r => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
    expect(res[6]).toEqual({ status: 'fulfilled', value: 70 });
  });

  it('createLimiter queues work beyond the limit, first come first served', async () => {
    const gate = createLimiter(2);
    const order: number[] = [];
    let peak = 0;
    await Promise.all([1, 2, 3, 4, 5].map(n => gate.run(async () => { peak = Math.max(peak, gate.active); order.push(n); await sleep(3); })));
    expect(peak).toBe(2);
    expect(order).toEqual([1, 2, 3, 4, 5]);
  });

  it('chunk splits batches', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

describe('timeouts that really cancel', () => {
  it('withDeadline aborts the request\'s own signal on timeout and throws AIRequestTimeoutError', async () => {
    let seen: AbortSignal | undefined;
    const p = withDeadline(signal => { seen = signal; return new Promise(() => {}); }, 20);
    await expect(p).rejects.toBeInstanceOf(AIRequestTimeoutError);
    expect(seen?.aborted).toBe(true);
  });

  it('withDeadline: leaving (parent abort) throws AIAbortedError, aborts the request and removes its listener', async () => {
    const parent = new AbortController();
    const remove = vi.spyOn(parent.signal, 'removeEventListener');
    let seen: AbortSignal | undefined;
    const p = withDeadline(signal => { seen = signal; return new Promise(() => {}); }, 10000, parent.signal);
    parent.abort();
    await expect(p).rejects.toBeInstanceOf(AIAbortedError);
    expect(seen?.aborted).toBe(true);
    expect(remove).toHaveBeenCalled();
  });

  it('a timed-out Gemini request is cancelled at the HTTP level (fetch sees the abort)', async () => {
    resetKeyStates();
    const signals: AbortSignal[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
      signals.push(init.signal as AbortSignal);
      return new Promise((_r, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    }));
    const p = prefs([key('google', 'g')], 'google');
    await expect(chatComplete(p, 'sys', [{ role: 'user', text: 'slow' }], { timeoutMs: 30 })).rejects.toBeInstanceOf(AIFailoverError);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every(s => s?.aborted)).toBe(true);
  });

  it('fetchWithTimeout gives up after its limit with a 504', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_r, reject) =>
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))));
    await expect(fetchWithTimeout('https://example.test', {}, 20)).rejects.toMatchObject({ status: 504, name: 'TimeoutError' });
  });

  it('sleep resolves early on abort and leaves no listener behind', async () => {
    const ctl = new AbortController();
    const remove = vi.spyOn(ctl.signal, 'removeEventListener');
    const t = Date.now();
    const p = sleep(10000, ctl.signal);
    ctl.abort();
    await p;
    expect(Date.now() - t).toBeLessThan(500);
    expect(remove).toHaveBeenCalled();
    const remove2 = vi.spyOn(ctl.signal, 'removeEventListener');
    const c2 = new AbortController();
    const r2 = vi.spyOn(c2.signal, 'removeEventListener');
    await sleep(5, c2.signal);
    expect(r2).toHaveBeenCalled(); // timer finished first: listener removed too
    remove2.mockRestore();
  });
});

describe('backoff with jitter on 429 / 5xx', () => {
  it('backoffDelay = base * 2^attempt + jitter (< one base), capped', () => {
    expect(backoffDelay(0, 1000, 30000, () => 0)).toBe(1000);
    expect(backoffDelay(1, 1000, 30000, () => 0)).toBe(2000);
    expect(backoffDelay(3, 1000, 30000, () => 0)).toBe(8000);
    expect(backoffDelay(2, 1000, 30000, () => 0.999)).toBe(4999);
    expect(backoffDelay(10, 1000, 30000, () => 0.5)).toBe(30000);
  });

  describe('withProviderFailover', () => {
    const saved = { ...FAILOVER_BACKOFF };
    beforeEach(() => { resetKeyStates(); Object.assign(FAILOVER_BACKOFF, { rounds: 2, baseMs: 5, capMs: 50 }); });
    afterEach(() => Object.assign(FAILOVER_BACKOFF, saved));

    it('waits and tries the whole chain again when every model was rate-limited', async () => {
      const p = prefs([key('anthropic', 'a')], 'anthropic');
      let calls = 0;
      const out = await withProviderFailover(p, async () => { calls++; if (calls < 3) throw httpError(429, 'rate limit'); return 'ok'; });
      expect(out).toBe('ok');
      expect(calls).toBe(3);
    });

    it('also backs off on server errors (5xx), at most `rounds` extra passes', async () => {
      const p = prefs([key('anthropic', 'a')], 'anthropic');
      let calls = 0;
      await expect(withProviderFailover(p, async () => { calls++; throw httpError(503); })).rejects.toBeInstanceOf(AIFailoverError);
      expect(calls).toBe(3); // first pass + 2 backoff rounds
    });

    it('does not wait on errors that will not clear by themselves (bad key, out of credit, timeout)', async () => {
      for (const err of [httpError(401), httpError(402, 'Payment required'), new AIRequestTimeoutError(10)]) {
        resetKeyStates();
        let calls = 0;
        await expect(withProviderFailover(prefs([key('anthropic', 'a')], 'anthropic'), async () => { calls++; throw err; })).rejects.toBeTruthy();
        expect(calls).toBe(1);
      }
    });

    it('leaving during the backoff wait stops at once', async () => {
      Object.assign(FAILOVER_BACKOFF, { rounds: 2, baseMs: 5000, capMs: 5000 });
      const ctl = new AbortController();
      const t = Date.now();
      const p = withProviderFailover(prefs([key('anthropic', 'a')], 'anthropic'), async () => { setTimeout(() => ctl.abort(), 10); throw httpError(429); }, { signal: ctl.signal });
      await expect(p).rejects.toBeInstanceOf(AIAbortedError);
      expect(Date.now() - t).toBeLessThan(1000);
    });
  });
});

describe('requests-per-minute pacing', () => {
  it('lets `rpm` requests through, then holds the next one until the oldest leaves the minute', async () => {
    let now = 0;
    const waits: number[] = [];
    const pacer = new RpmPacer(() => now, async ms => { waits.push(ms); now += ms; });
    for (let i = 0; i < 3; i++) await pacer.acquire('s', 3);
    expect(waits).toEqual([]);
    now = 10000;
    await pacer.acquire('s', 3);
    expect(waits.length).toBe(1);
    expect(waits[0]).toBeGreaterThanOrEqual(50000);
    expect(pacer.used('s')).toBeLessThanOrEqual(3);
  });

  it('OpenRouter free models are held to 20 a minute; other keys are paced only after a 429', () => {
    const saved = RPM_LIMITS.enabled;
    RPM_LIMITS.enabled = true;
    try {
      resetPacingForTests();
      expect(rpmLimit('openrouter', 'nvidia/nemotron-3.5-lightning:free', 'sk-or-123456')).toBe(20);
      expect(rpmLimit('google', 'gemini-2.5-flash', 'AIza-abcdef')).toBe(0);
    } finally {
      RPM_LIMITS.enabled = saved;
    }
  });
});

describe('upgrade-safe migrations', () => {
  beforeEach(() => localStorage.clear());

  it('a failed step puts back what it changed, keeps the version, and deletes nothing', async () => {
    localStorage.setItem(SCHEMA_KEY, '1');
    localStorage.setItem('eq_notes_v1', 'my notes');
    const step = MIGRATIONS.find(m => m.to === 2)!;
    const original = step.run;
    step.run = () => {
      localStorage.setItem('eq_notes_v1', 'half-migrated');
      localStorage.setItem('eq_new_key', 'saved meanwhile');
      throw new Error('boom');
    };
    try {
      const report = await runMigrations();
      expect(report.to).toBe(1);
      expect(readSchemaVersion()).toBe(1);
      expect(localStorage.getItem('eq_notes_v1')).toBe('my notes');
      expect(localStorage.getItem('eq_new_key')).toBe('saved meanwhile'); // never deleted
    } finally {
      step.run = original;
    }
  });

  it('rollbackLocalStorage only rewrites values that changed', () => {
    localStorage.setItem('eq_a', '1');
    localStorage.setItem('eq_b', '2');
    localStorage.setItem('eq_b', '3');
    expect(rollbackLocalStorage({ eq_a: '1', eq_b: '2' })).toBe(1);
    expect(localStorage.getItem('eq_b')).toBe('2');
  });
});
