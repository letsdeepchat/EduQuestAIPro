import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  normalizeQuestion, normalizeQuestionBatch, withTimeout, AIRequestTimeoutError, AIAbortedError,
  withProviderFailover, getProviderChain, resetKeyStates, validateKey,
  rankOpenRouterModels, openRouterFallbackModels, clearCooldowns, getBestKey, quotaCooldown,
  isOpenRouterFreeModel, sanitizeAIConfig, getCachedOpenRouterModels,
  loadAIPriority, saveAIPriority, buildAutomaticChain,
} from './aiService';
import { normalizeSyllabus, getCachedSyllabus, cacheSyllabus } from './syllabus';
import { planExam, parseDurationMinutes, BATCH_SIZE, STARTER_SIZE } from './examPlan';
import { startQuestionStream } from './questionStream';
import type { AIKeyEntry, Question, UserPreferences } from '../types';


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
    expect(ids[1]).toBe('openrouter:nvidia/nemotron-3.5-super-vl:free');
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
    expect(res.note).toMatch(/Only free models/);
    expect(fetchMock.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/key');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer sk-or-v1-abc');
  });

  it('reports a rejected key as invalid', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 401, message: 'No auth credentials found' } }), { status: 401 })));
    const res = await validateKey('openrouter', 'sk-or-bad');
    expect(res.valid).toBe(false);
    expect(res.kind).toBe('auth');
  });

  it('lists only free models: the free router first, then :free chat models; paid and non-chat models are dropped', () => {
    const ranked = rankOpenRouterModels([
      { id: 'openai/gpt-5.5', name: 'GPT', pricing: { prompt: '0.00001', completion: '0.00003' }, context_length: 400000 },
      { id: 'small/free-model:free', name: 'Small', pricing: { prompt: '0', completion: '0' }, context_length: 32000 },
      { id: 'big/free-model:free', name: 'Big', pricing: { prompt: '0', completion: '0' }, context_length: 262000 },
      { id: 'openrouter/free', name: 'Free router', pricing: { prompt: '-1', completion: '-1' } },
      { id: 'acme/embed-v1', name: 'Embed', pricing: { prompt: '0', completion: '0' } },
    ]);
    expect(ranked.map(m => m.id)).toEqual(['openrouter/free', 'big/free-model:free', 'small/free-model:free']);
  });

  it('never calls a paid OpenRouter model, even if one was saved earlier', () => {
    resetKeyStates();
    expect(isOpenRouterFreeModel('openai/gpt-6-sol')).toBe(false);
    expect(isOpenRouterFreeModel('openrouter/auto')).toBe(false);
    expect(isOpenRouterFreeModel('google/gemma-4-31b-it:free')).toBe(true);
    expect(sanitizeAIConfig({ provider: 'openrouter' as const, model: 'openai/gpt-6-sol' }).model).toBe('openrouter/free');
    expect(sanitizeAIConfig({ provider: 'openai' as const, model: 'gpt-5-mini' }).model).toBe('gpt-5-mini');
    const chain = getProviderChain(prefs([key('openrouter', 'or')], 'openrouter', 'openai/gpt-6-sol'));
    expect(chain.length).toBeGreaterThan(0);
    expect(chain.every(c => isOpenRouterFreeModel(c.model))).toBe(true);
  });

  it('drops paid models from an older cached model list', () => {
    localStorage.setItem('edu_quest_openrouter_models', JSON.stringify({ at: 1, models: [
      { id: 'openrouter/free', name: 'Free', free: true }, { id: 'openai/gpt-6-sol', name: 'Sol', free: false }, { id: 'x/y:free', name: 'Y', free: true },
    ] }));
    expect(getCachedOpenRouterModels().map(m => m.id)).toEqual(['openrouter/free', 'x/y:free']);
  });

  it("pauses every OpenRouter free model when the account's free limit is hit", () => {
    const daily = quotaCooldown('openrouter', 'x/y:free', httpError(429, 'Rate limit exceeded: free-models-per-day'));
    expect(daily.scope).toBe('*');
    expect(daily.ms).toBeGreaterThan(0);
    expect(quotaCooldown('openrouter', 'x/y:free', httpError(429, 'Rate limit exceeded: free-models-per-min')).ms).toBe(60000);
  });

  it('only ever falls back to free OpenRouter models', () => {
    const list = openRouterFallbackModels();
    expect(list[0]).toBe('nvidia/nemotron-3.5-super-vl:free');
    expect(list).toContain('openrouter/free');
    // A live catalogue drops models OpenRouter no longer lists; Nemotron still leads.
    localStorage.setItem('edu_quest_openrouter_models', JSON.stringify({ at: Date.now(), models: [
      { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', name: 'Ultra', free: true }, { id: 'new/model:free', name: 'New', free: true },
    ] }));
    expect(openRouterFallbackModels()).toEqual(['nvidia/nemotron-3-ultra-550b-a55b:free', 'openrouter/free', 'new/model:free']);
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

  it('practice is 10 questions on one chapter: a small starter batch, then the rest', () => {
    const plan = planExam(false, null, 'Algebra');
    expect(plan.total).toBe(10);
    expect(plan.sections).toEqual([{ name: 'Algebra', planned: 10 }]);
    expect(plan.jobs.map(j => j.count)).toEqual([2, 8]);
    expect(STARTER_SIZE).toBe(2);
    expect(BATCH_SIZE).toBe(10);
    expect(plan.jobs[0].starter).toBe(true);
  });

  it('mock tests ask for starter questions in every section first, then fill each section', () => {
    const plan = planExam(true, {
      title: 'T', examInfo: '', duration: '1 hour',
      sections: [{ name: 'Maths', icon: '', description: '', topics: [], questionCount: 22 }, { name: 'GK', icon: '', description: '', topics: [], questionCount: 3 }],
    });
    expect(plan.total).toBe(25);
    expect(plan.durationSeconds).toBe(3600);
    expect(plan.sections).toEqual([{ name: 'Maths', planned: 22 }, { name: 'GK', planned: 3 }]);
    expect(plan.jobs).toEqual([
      { section: 'Maths', count: 2, starter: true }, { section: 'GK', count: 2, starter: true },
      { section: 'Maths', count: 10 }, { section: 'Maths', count: 10 }, { section: 'GK', count: 1 },
    ]);
    expect(plan.jobs.every(j => j.count <= BATCH_SIZE)).toBe(true);
  });

  it('follows the official question count, not a fixed 35', () => {
    const sec = (name: string, questionCount?: number) => ({ name, icon: '', description: '', topics: [], questionCount });
    const imo = planExam(true, { title: 'IMO', examInfo: '', totalQuestions: '35', duration: '60 minutes', sections: [sec('Logical Reasoning', 10), sec('Mathematical Reasoning', 10), sec('Everyday Mathematics', 10), sec("Achievers' Section", 5)] });
    expect(imo.total).toBe(35);
    const neet = planExam(true, { title: 'NEET', examInfo: '', totalQuestions: '180', duration: '3 hours 20 minutes', sections: [sec('Physics', 45), sec('Chemistry', 45), sec('Biology', 90)] });
    expect(neet.total).toBe(180);
    expect(neet.durationSeconds).toBe(200 * 60);
    // Sections without a count share what the stated total leaves.
    const upsc = planExam(true, { title: 'UPSC', examInfo: '', totalQuestions: '100', duration: '2 hours', sections: [sec('History', 20), sec('Polity'), sec('Economy'), sec('Geography')] });
    expect(upsc.sections.map(s => s.planned)).toEqual([20, 26, 26, 26]);
    // 200 questions fit in about 20 requests plus one starter per section.
    const bank = planExam(true, { title: 'Bank', examInfo: '', totalQuestions: '200', duration: '120 minutes', sections: [sec('Reasoning', 50), sec('English', 50), sec('Quant', 50), sec('GA', 50)] });
    expect(bank.total).toBe(200);
    expect(bank.jobs.length).toBeLessThanOrEqual(24);
  });

  it('caps very long papers at 200 and keeps the same time per question', () => {
    const plan = planExam(true, { title: 'T', examInfo: '', totalQuestions: '300', duration: '300 minutes', sections: [] });
    expect(plan.total).toBe(200);
    expect(plan.durationSeconds).toBe(200 * 60);
  });
});

describe('question stream', () => {
  const makeQ = (tag: string, n: number): Question[] => Array.from({ length: n }, (_, i) => ({
    id: 'x', text: `${tag} question ${i}`, options: ['a', 'b', 'c', 'd'], correctAnswer: 0, explanation: '', difficulty: 'Easy',
  }));
  const deferred = <T,>() => { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
  const flush = () => new Promise(r => setTimeout(r, 0));

  it('writes starter questions for every section at once, then two batches at a time', async () => {
    const started: string[] = [];
    const calls: { job: any; d: ReturnType<typeof deferred<Question[]>> }[] = [];
    startQuestionStream({
      jobs: [
        { section: 'A', count: 3, starter: true }, { section: 'B', count: 3, starter: true }, { section: 'C', count: 3, starter: true },
        { section: 'A', count: 5 }, { section: 'B', count: 5 }, { section: 'C', count: 5 },
      ],
      generate: job => { started.push(`${job.section}${job.starter ? '*' : ''}`); const d = deferred<Question[]>(); calls.push({ job, d }); return d.promise; },
      concurrency: 2, starterConcurrency: 4,
    }, { onQuestions: () => {}, onFatal: () => {} });
    expect(started).toEqual(['A*', 'B*', 'C*']); // all sections at once, background waits
    calls[0].d.resolve(makeQ('a', 3));
    calls[1].d.resolve(makeQ('b', 3));
    await flush();
    expect(started).toEqual(['A*', 'B*', 'C*', 'A']); // 1 starter still running + 1 background
  });

  it('shows each batch as soon as it is ready, tagged with its section', async () => {
    const calls = [deferred<Question[]>(), deferred<Question[]>()];
    let n = 0;
    const got: Question[][] = [];
    startQuestionStream({ jobs: [{ section: 'A', count: 2, starter: true }, { section: 'B', count: 2, starter: true }], generate: () => calls[n++].promise, idPrefix: 'p' }, {
      onQuestions: b => got.push(b), onFatal: () => {},
    });
    calls[1].resolve(makeQ('b', 2));
    await flush();
    expect(got).toHaveLength(1);
    expect(got[0].map(q => q.section)).toEqual(['B', 'B']);
    expect(got[0].map(q => q.id)).toEqual(['p-1-0', 'p-1-1']);
    calls[0].resolve(makeQ('a', 2));
    await flush();
    expect(got[1].map(q => q.section)).toEqual(['A', 'A']);
  });

  it('writes the section the student is in next', async () => {
    const started: string[] = [];
    const stream = startQuestionStream({
      jobs: [{ section: 'A', count: 5 }, { section: 'B', count: 5 }, { section: 'C', count: 5 }],
      generate: async job => { started.push(job.section); return makeQ(job.section + started.length, 5); },
      concurrency: 1,
    }, { onQuestions: () => {}, onFatal: () => {} });
    stream.prioritize('C');
    await flush(); await flush(); await flush();
    expect(started).toEqual(['A', 'C', 'B']);
  });

  it('tops up a batch that came back short', async () => {
    const counts: number[] = [];
    startQuestionStream({ jobs: [{ section: 'A', count: 5 }], generate: async job => { counts.push(job.count); return makeQ(`t${counts.length}`, counts.length === 1 ? 3 : job.count); } }, {
      onQuestions: () => {}, onFatal: () => {},
    });
    await flush(); await flush();
    expect(counts).toEqual([5, 2]);
  });

  it('reports a failure only when nothing at all could be written', async () => {
    const onFatal = vi.fn();
    const generate = vi.fn().mockRejectedValue(httpError(429, 'quota'));
    startQuestionStream({ jobs: [{ section: 'A', count: 3, starter: true }, { section: 'B', count: 3, starter: true }, { section: 'A', count: 5 }], generate, concurrency: 2 }, { onQuestions: () => {}, onFatal });
    for (let i = 0; i < 6; i++) await flush();
    expect(onFatal).toHaveBeenCalledTimes(1);
    expect(onFatal.mock.calls[0][0].message).toBe('quota');
    expect(generate.mock.calls.length).toBeLessThanOrEqual(4); // each starter once more, never the background batch
  });

  it('retries background batches a bounded number of times, then offers Retry', async () => {
    const progress: { pending: number; failed: number }[] = [];
    let call = 0;
    const generate = vi.fn().mockImplementation(async () => {
      call++;
      if (call === 1) return makeQ('first', 2);
      throw httpError(503, 'busy');
    });
    const stream = startQuestionStream({ jobs: [{ section: 'A', count: 2 }, { section: 'A', count: 2 }], generate, concurrency: 1, backoffMs: [1, 1] }, {
      onQuestions: () => {}, onProgress: p => progress.push(p), onFatal: () => {},
    });
    await new Promise(r => setTimeout(r, 30));
    expect(generate).toHaveBeenCalledTimes(4); // 1 + three tries for the background batch
    expect(progress[progress.length - 1]).toMatchObject({ pending: 0, failed: 2, bySection: { A: { pending: 0, failed: 2 } } });
    generate.mockResolvedValue(makeQ('again', 2));
    stream.retryFailed();
    await flush(); await flush();
    expect(progress[progress.length - 1]).toMatchObject({ pending: 0, failed: 0 });
  });

  it('stops all work when cancelled', async () => {
    const onQuestions = vi.fn();
    const d = deferred<Question[]>();
    const stream = startQuestionStream({ jobs: [{ section: 'A', count: 2 }], generate: () => d.promise }, { onQuestions, onFatal: () => {} });
    stream.cancel();
    d.resolve(makeQ('late', 2));
    await flush();
    expect(onQuestions).not.toHaveBeenCalled();
  });
});

describe('syllabus data', () => {
  afterEach(() => localStorage.clear());
  const prefsS = { language: 'English', className: '12', examType: 'JEE', subject: 'Physics' } as UserPreferences;

  it('cleans the AI reply into the shape the syllabus view renders', () => {
    const s = normalizeSyllabus({
      title: 'JEE 2026', examInfo: { summary: 'New pattern' }, totalQuestions: 75,
      sections: [
        { name: 'Physics', icon: 'https://x/icon.png', questionCount: '25 questions', topics: [{ id: 't1', name: 'Kinematics' }, { name: 'Optics' }] },
        { name: 'Maths', icon: '📐', topics: [{ id: 't1', name: 'Calculus' }] },
        { name: '' },
      ],
      sources: [{ title: 'NTA', uri: 'https://nta.ac.in' }, { title: 'bad', uri: 'javascript:alert(1)' }],
    });
    expect(s.examInfo).toBe('New pattern');
    expect(s.totalQuestions).toBe('75');
    expect(s.sections.map(x => x.name)).toEqual(['Physics', 'Maths']);
    expect(s.sections[0].icon).toBe('📘');
    expect(s.sections[0].questionCount).toBe(25);
    expect(s.sections[0].topics.map(t => t.section)).toEqual(['Physics', 'Physics']);
    const ids = s.sections.flatMap(x => x.topics.map(t => t.id));
    expect(new Set(ids).size).toBe(ids.length); // duplicate ids made unique
    expect(s.sources).toEqual([{ title: 'NTA', uri: 'https://nta.ac.in' }]);
    expect(() => normalizeSyllabus({ title: 'x', sections: [] })).toThrow();
  });

  it('reopens the same exam from the device cache', () => {
    expect(getCachedSyllabus(prefsS)).toBeNull();
    cacheSyllabus(prefsS, normalizeSyllabus({ title: 'JEE', sections: [{ name: 'Physics', topics: [{ name: 'Waves' }] }] }));
    expect(getCachedSyllabus(prefsS)?.data.title).toBe('JEE');
    expect(getCachedSyllabus({ ...prefsS, subject: 'Chemistry' })).toBeNull();
  });
});

describe('failover order set in AI Core', () => {
  afterEach(() => { localStorage.clear(); resetKeyStates(); });
  const ids = (p: UserPreferences) => getProviderChain(p).map(c => `${c.provider}:${c.model}`);

  it('follows the student\'s order exactly; removed models are never used', () => {
    resetKeyStates();
    const p = { ...prefs([key('google', 'g'), key('anthropic', 'a'), key('openai', 'o')]), aiPriority: [
      { provider: 'anthropic' as const, model: 'claude-haiku-5-5' },
      { provider: 'google' as const, model: 'gemini-2.5-flash' },
    ] };
    expect(ids(p)).toEqual(['anthropic:claude-haiku-5-5', 'google:gemini-2.5-flash']);
  });

  it('moves down the student\'s order when the top model runs out of tokens', async () => {
    resetKeyStates();
    const p = { ...prefs([key('google', 'g'), key('openrouter', 'or')]), aiPriority: [
      { provider: 'openrouter' as const, model: 'openrouter/free' },
      { provider: 'google' as const, model: 'gemini-2.5-flash' },
    ] };
    const seen: string[] = [];
    const out = await withProviderFailover(p, async q => {
      seen.push(q.aiConfig!.model);
      if (q.aiConfig!.provider === 'openrouter') throw httpError(429, 'Rate limit exceeded: free-models-per-day');
      return 'ok';
    });
    expect(out).toBe('ok');
    expect(seen).toEqual(['openrouter/free', 'gemini-2.5-flash']);
  });

  it('skips listed models without a key and swaps paid OpenRouter models for the free router', () => {
    resetKeyStates();
    const p = { ...prefs([key('openrouter', 'or')]), aiPriority: [
      { provider: 'anthropic' as const, model: 'claude-opus-5-5' },
      { provider: 'openrouter' as const, model: 'openai/gpt-6-sol' },
    ] };
    expect(ids(p)).toEqual(['openrouter:openrouter/free']);
  });

  it('uses the automatic order when no listed provider has a key', () => {
    resetKeyStates();
    const p = { ...prefs([key('google', 'g')], 'google', 'gemini-2.5-flash'), aiPriority: [{ provider: 'openai' as const, model: 'gpt-5' }] };
    expect(ids(p)[0]).toBe('google:gemini-2.5-flash');
    const auto = buildAutomaticChain({ provider: 'google', model: 'gemini-2.5-flash' });
    expect(auto[0].provider).toBe('openrouter');
    expect(auto.find(c => c.provider === 'google')).toEqual({ provider: 'google', model: 'gemini-2.5-flash' });
  });

  it('saves and loads the order on the device', () => {
    expect(loadAIPriority()).toBeUndefined();
    saveAIPriority([{ provider: 'openrouter', model: 'openai/gpt-6-sol' }, { provider: 'google', model: 'gemini-2.5-flash', apiKey: 'secret' }]);
    expect(localStorage.getItem('edu_quest_ai_priority')).not.toContain('secret');
    expect(loadAIPriority()).toEqual([{ provider: 'openrouter', model: 'openrouter/free' }, { provider: 'google', model: 'gemini-2.5-flash' }]);
    saveAIPriority(null);
    expect(loadAIPriority()).toBeUndefined();
  });
});
