import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  normalizeQuestion, normalizeQuestionBatch, withTimeout, AIRequestTimeoutError, AIAbortedError,
  withProviderFailover, getProviderChain, resetKeyStates, setFallbackSpacingForTests, validateKey,
  rankOpenRouterModels, openRouterFallbackModels, clearCooldowns, getBestKey, quotaCooldown,
} from './aiService';
import { planExam, parseDurationMinutes, BATCH_SIZE } from './examPlan';
import { startQuestionStream } from './questionStream';
import type { AIKeyEntry, Question, UserPreferences } from '../types';

setFallbackSpacingForTests(0);

const key = (provider: AIKeyEntry['provider'], k: string): AIKeyEntry => ({ provider, key: k, status: 'active', usageCount: 0 });
const prefs = (keys: AIKeyEntry[], provider: AIKeyEntry['provider'] = 'google', model = 'primary-model'): UserPreferences => ({
  language: 'English', className: '12', examType: 'JEE',
  aiConfig: { provider, model },
  apiKeys: keys, ignoreSystemKeys: true,
});
const httpError = (status: number, message = `HTTP ${status}`) => Object.assign(new Error(message), { status });

describe('normalizeQuestion', () => {
  it('accepts letter, number and option-text answers', () => {
    const base = { text: 'Q?', options: ['A) one', 'B) two', 'three', 'four'], explanation: 'because' };
    expect(normalizeQuestion({ ...base, correctAnswer: 'B' }, 0)!.correctAnswer).toBe(1);
    expect(normalizeQuestion({ ...base, correctAnswer: 2 }, 0)!.correctAnswer).toBe(2);
    expect(normalizeQuestion({ ...base, answer: 'four' }, 0)!.correctAnswer).toBe(3);
    // "A) " prefixes are stripped from option text
    expect(normalizeQuestion({ ...base, correctAnswer: 0 }, 0)!.options[0]).toBe('one');
  });

  it('rejects questions without four options or with an answer out of range', () => {
    expect(normalizeQuestion({ text: 'Q?', options: ['a', 'b', 'c'], correctAnswer: 0 }, 0)).toBeNull();
    expect(normalizeQuestion({ text: 'Q?', options: ['a', 'b', 'c', 'd'], correctAnswer: 7 }, 0)).toBeNull();
    expect(normalizeQuestion({ options: ['a', 'b', 'c', 'd'], correctAnswer: 0 }, 0)).toBeNull();
  });

  it('keeps passage, assertion/reason, steps and the diagram prompt', () => {
    const q = normalizeQuestion({
      text: 'Choose', options: ['1', '2', '3', '4'], correctAnswer: 0,
      assertion: 'A is true', reason: 'R explains A', steps: ['s1', '', 's2'], diagram_prompt: 'A right triangle',
    }, 0, 'Physics')!;
    expect(q.kind).toBe('assertion_reason');
    expect(q.steps).toEqual(['s1', 's2']);
    expect(q.diagramPrompt).toBe('A right triangle');
    expect(q.section).toBe('Physics');
  });

  it('drops repeats inside a batch and against earlier questions', () => {
    const q = (text: string) => ({ text, options: ['a', 'b', 'c', 'd'], correctAnswer: 0 });
    const out = normalizeQuestionBatch({ questions: [q('What is 2+2?'), q('what is 2 + 2 ?'), q('Speed of light?'), q('Old one')] }, undefined, ['Old one']);
    expect(out.map(x => x.text)).toEqual(['What is 2+2?', 'Speed of light?']);
  });
});

describe('withTimeout', () => {
  it('rejects with a timeout error when the model is too slow', async () => {
    vi.useFakeTimers();
    const p = withTimeout(new Promise(() => {}), 1000).catch(e => e);
    await vi.advanceTimersByTimeAsync(1001);
    expect(await p).toBeInstanceOf(AIRequestTimeoutError);
    vi.useRealTimers();
  });

  it('rejects at once when the exam is left', async () => {
    const ctrl = new AbortController();
    const p = withTimeout(new Promise(() => {}), 60000, ctrl.signal).catch(e => e);
    ctrl.abort();
    expect(await p).toBeInstanceOf(AIAbortedError);
  });
});

describe('failover for question writing', () => {
  it('moves on to the next model after a timeout', async () => {
    resetKeyStates();
    const seen: string[] = [];
    const out = await withProviderFailover(prefs([key('google', 'g')]), async p => {
      seen.push(p.aiConfig!.model);
      if (seen.length === 1) throw new AIRequestTimeoutError(40000);
      return 'ok';
    });
    expect(out).toBe('ok');
    expect(seen).toHaveLength(2);
  });

  it('moves on when a model returns no usable questions', async () => {
    resetKeyStates();
    const seen: string[] = [];
    await withProviderFailover(prefs([key('google', 'g')]), async p => {
      seen.push(p.aiConfig!.model);
      if (seen.length === 1) throw Object.assign(new Error('no usable questions'), { status: 502, tryNextModel: true });
      return 'ok';
    });
    expect(seen).toHaveLength(2);
  });

  it('stops trying other models once the student leaves', async () => {
    resetKeyStates();
    const seen: string[] = [];
    const err = await withProviderFailover(prefs([key('google', 'g'), key('openai', 'o')]), async p => {
      seen.push(p.aiConfig!.model);
      throw new AIAbortedError();
    }).catch(e => e);
    expect(err).toBeInstanceOf(AIAbortedError);
    expect(seen).toHaveLength(1);
  });

  it('Retry clears paused models', () => {
    resetKeyStates();
    const p = prefs([key('google', 'g')]);
    expect(getBestKey('google', p, 'gemini-2.5-flash')).toBe('g');
    // Pause the model the way a 429 does, then clear it.
    withProviderFailover(p, async () => { throw httpError(429, 'RESOURCE_EXHAUSTED'); }).catch(() => {});
    clearCooldowns();
    expect(getBestKey('google', p, 'primary-model')).toBe('g');
  });
});

describe('OpenRouter', () => {
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

  it('can be the primary provider and falls back to free models, then other providers', () => {
    resetKeyStates();
    const chain = getProviderChain(prefs([key('openrouter', 'or'), key('google', 'g')], 'openrouter', 'google/gemma-4-31b-it:free'));
    const ids = chain.map(c => `${c.provider}:${c.model}`);
    expect(ids[0]).toBe('openrouter:google/gemma-4-31b-it:free');
    expect(ids[1]).toBe('openrouter:openrouter/free');
    expect(ids.filter(i => i.startsWith('openrouter:')).every(i => /:free$|openrouter\/free$/.test(i))).toBe(true);
    expect(ids.some(i => i.startsWith('google:'))).toBe(true);
  });

  it('switches to another free OpenRouter model on a 429, then to Gemini', async () => {
    resetKeyStates();
    const seen: string[] = [];
    const out = await withProviderFailover(prefs([key('openrouter', 'or'), key('google', 'g')], 'openrouter', 'openrouter/free'), async p => {
      seen.push(`${p.aiConfig!.provider}:${p.aiConfig!.model}`);
      if (p.aiConfig!.provider === 'openrouter') throw httpError(429, 'Rate limit exceeded');
      return 'ok';
    });
    expect(out).toBe('ok');
    expect(seen.filter(s => s.startsWith('openrouter:')).length).toBeGreaterThan(1);
    expect(seen[seen.length - 1]).toMatch(/^google:/);
  });

  it('pauses only the model that ran out of credit (402)', () => {
    expect(quotaCooldown('openrouter', 'some/paid-model', httpError(402, 'Insufficient credits')).scope).toBe('some/paid-model');
  });

  it('checks a key with GET /key and reports the free allowance', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => url.endsWith('/key')
      ? new Response(JSON.stringify({ data: { free_model_daily_requests: { used: 3, limit: 50, remaining: 47 }, limit_remaining: null } }), { status: 200 })
      : new Response(JSON.stringify({ data: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await validateKey('openrouter', ' sk-or-v1-abc ');
    expect(res.valid).toBe(true);
    expect(res.note).toMatch(/3 of 50/);
    expect(fetchMock.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/key');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer sk-or-v1-abc');
  });

  it('reports a rejected key as invalid', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 401, message: 'No auth credentials found' } }), { status: 401 })));
    const res = await validateKey('openrouter', 'sk-or-bad');
    expect(res.valid).toBe(false);
    expect(res.kind).toBe('auth');
  });

  it('ranks the free router first, then free chat models, and skips non-chat models', () => {
    const ranked = rankOpenRouterModels([
      { id: 'openai/gpt-5.5', name: 'GPT', pricing: { prompt: '0.00001', completion: '0.00003' }, context_length: 400000 },
      { id: 'small/free-model:free', name: 'Small', pricing: { prompt: '0', completion: '0' }, context_length: 32000 },
      { id: 'big/free-model:free', name: 'Big', pricing: { prompt: '0', completion: '0' }, context_length: 262000 },
      { id: 'openrouter/free', name: 'Free router', pricing: { prompt: '-1', completion: '-1' } },
      { id: 'acme/embed-v1', name: 'Embed', pricing: { prompt: '0', completion: '0' } },
    ]);
    expect(ranked.map(m => m.id)).toEqual(['openrouter/free', 'big/free-model:free', 'small/free-model:free', 'openai/gpt-5.5']);
  });

  it('only ever falls back to free OpenRouter models', () => {
    const list = openRouterFallbackModels();
    expect(list[0]).toBe('openrouter/free');
    expect(list.every(m => m === 'openrouter/free' || m.endsWith(':free'))).toBe(true);
  });
});

describe('planExam', () => {
  it('reads durations written in hours or minutes', () => {
    expect(parseDurationMinutes('3 hours')).toBe(180);
    expect(parseDurationMinutes('2 hrs 30 min')).toBe(150);
    expect(parseDurationMinutes('90 Minutes')).toBe(90);
    expect(parseDurationMinutes('60')).toBe(60);
    expect(parseDurationMinutes(undefined)).toBeUndefined();
  });

  it('practice is 10 questions in two small batches', () => {
    const plan = planExam(false);
    expect(plan.total).toBe(10);
    expect(plan.jobs.map(j => j.count)).toEqual([5, 5]);
  });

  it('mock tests follow the syllabus sections in batches of five', () => {
    const plan = planExam(true, {
      title: 'T', examInfo: '', duration: '1 hour',
      sections: [{ name: 'Maths', icon: '', description: '', topics: [], questionCount: 12 }, { name: 'GK', icon: '', description: '', topics: [], questionCount: 3 }],
    });
    expect(plan.total).toBe(15);
    expect(plan.durationSeconds).toBe(3600);
    expect(plan.jobs).toEqual([{ section: 'Maths', count: 5 }, { section: 'Maths', count: 5 }, { section: 'Maths', count: 2 }, { section: 'GK', count: 3 }]);
    expect(plan.jobs.every(j => j.count <= BATCH_SIZE)).toBe(true);
  });

  it('caps very long papers and keeps the same time per question', () => {
    const plan = planExam(true, { title: 'T', examInfo: '', totalQuestions: '200', duration: '200 minutes', sections: [] });
    expect(plan.total).toBe(100);
    expect(plan.durationSeconds).toBe(100 * 60);
  });
});

describe('question stream', () => {
  const makeQ = (tag: string, n: number): Question[] => Array.from({ length: n }, (_, i) => ({
    id: 'x', text: `${tag} question ${i}`, options: ['a', 'b', 'c', 'd'], correctAnswer: 0, explanation: '', difficulty: 'Easy',
  }));
  const deferred = <T,>() => { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
  const flush = () => new Promise(r => setTimeout(r, 0));

  it('shows the first batch to finish at once and appends the rest in paper order', async () => {
    const calls = [deferred<Question[]>(), deferred<Question[]>(), deferred<Question[]>()];
    let n = 0;
    const got: string[][] = [];
    startQuestionStream({ jobs: [{ count: 2 }, { count: 2 }, { count: 2 }], generate: () => calls[n++].promise, concurrency: 2 }, {
      onQuestions: batch => got.push(batch.map(q => q.text)),
      onFatal: () => { throw new Error('should not fail'); },
    });
    expect(n).toBe(2); // two in flight
    calls[1].resolve(makeQ('second', 2));
    await flush();
    expect(got).toEqual([['second question 0', 'second question 1']]);
    expect(n).toBe(3);
    calls[2].resolve(makeQ('third', 2));
    await flush();
    expect(got).toHaveLength(1); // third waits for the first
    calls[0].resolve(makeQ('first', 2));
    await flush();
    expect(got[1]).toEqual(['first question 0', 'first question 1', 'third question 0', 'third question 1']);
  });

  it('gives each question a unique id and the planned section', async () => {
    const got: Question[] = [];
    startQuestionStream({ jobs: [{ count: 2, section: 'GK' }], generate: async () => makeQ('a', 2), idPrefix: 'p' }, {
      onQuestions: b => got.push(...b), onFatal: () => {},
    });
    await flush();
    expect(got.map(q => q.id)).toEqual(['p-0-0', 'p-0-1']);
    expect(got.every(q => q.section === 'GK')).toBe(true);
  });

  it('reports a failure only when nothing at all could be written', async () => {
    const onFatal = vi.fn();
    const generate = vi.fn().mockRejectedValue(httpError(429, 'quota'));
    startQuestionStream({ jobs: [{ count: 5 }, { count: 5 }, { count: 5 }], generate, concurrency: 2 }, { onQuestions: () => {}, onFatal });
    await flush(); await flush();
    expect(onFatal).toHaveBeenCalledTimes(1);
    expect(onFatal.mock.calls[0][0].message).toBe('quota');
    expect(generate).toHaveBeenCalledTimes(2); // no third request once both failed
  });

  it('retries background batches a bounded number of times, then offers Retry', async () => {
    const progress: { pending: number; failed: number }[] = [];
    let call = 0;
    const generate = vi.fn().mockImplementation(async () => {
      call++;
      if (call === 1) return makeQ('first', 2);
      throw httpError(503, 'busy');
    });
    const stream = startQuestionStream({ jobs: [{ count: 2 }, { count: 2 }], generate, concurrency: 1, backoffMs: [1, 1] }, {
      onQuestions: () => {}, onProgress: p => progress.push(p), onFatal: () => {},
    });
    await new Promise(r => setTimeout(r, 30));
    expect(generate).toHaveBeenCalledTimes(4); // 1 + three tries for the background batch
    expect(progress[progress.length - 1]).toEqual({ pending: 0, failed: 2 });
    generate.mockResolvedValue(makeQ('again', 2));
    stream.retryFailed();
    await flush(); await flush();
    expect(progress[progress.length - 1]).toEqual({ pending: 0, failed: 0 });
  });

  it('stops all work when cancelled', async () => {
    const onQuestions = vi.fn();
    const d = deferred<Question[]>();
    const stream = startQuestionStream({ jobs: [{ count: 2 }], generate: () => d.promise }, { onQuestions, onFatal: () => {} });
    stream.cancel();
    d.resolve(makeQ('late', 2));
    await flush();
    expect(onQuestions).not.toHaveBeenCalled();
  });
});
