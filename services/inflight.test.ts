import { describe, it, expect, beforeEach } from 'vitest';
import { inFlightStats, requestKey, resetInFlightForTests, shareInFlight } from './inflight';

beforeEach(() => resetInFlightForTests());

describe('Shared in-flight AI requests (1.0.20)', () => {
  it('a double tap makes one request; both get the answer', async () => {
    let calls = 0;
    const run = () => new Promise<string>(r => { calls++; setTimeout(() => r('answer'), 5); });
    const key = requestKey('chat', 'system', [{ role: 'user', text: 'same' }]);
    const [a, b] = await Promise.all([shareInFlight(key, run), shareInFlight(key, run)]);
    expect([a, b, calls]).toEqual(['answer', 'answer', 1]);
    expect(inFlightStats()).toEqual({ running: 0, shared: 1 });
    await shareInFlight(key, run); // finished requests are not cached
    expect(calls).toBe(2);
  });

  it('different content is never shared, and a cancelled request is not joined', async () => {
    let calls = 0;
    const run = () => new Promise<string>(r => { calls++; setTimeout(() => r('x'), 5); });
    await Promise.all([shareInFlight(requestKey('a'), run), shareInFlight(requestKey('b'), run)]);
    expect(calls).toBe(2);
    const ctl = new AbortController();
    const first = shareInFlight(requestKey('c'), run, ctl.signal);
    ctl.abort();
    await Promise.all([first, shareInFlight(requestKey('c'), run)]);
    expect(calls).toBe(4);
  });
});
