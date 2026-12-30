/** 1.0.26: hung models no longer keep the student waiting; questions appear while they are written; papers are prepared ahead. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question, SyllabusData, UserPreferences } from '../types';

const h = vi.hoisted(() => ({ calls: [] as { at: number; params: any; aborted: boolean }[], reply: (_p: any): any => 'hang' }));
vi.mock('openai', () => ({ default: class { chat = { completions: { create: (params: any, o: any) => {
  const call = { at: Date.now(), params, aborted: false };
  h.calls.push(call);
  o?.signal?.addEventListener('abort', () => { call.aborted = true; });
  const r = h.reply(params);
  if (r === 'hang') return new Promise((_, rej) => o?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  if (r instanceof Error) return Promise.reject(r);
  if (typeof r === 'function') return Promise.resolve(r());
  return Promise.resolve({ choices: [{ message: { content: r } }] });
} } } } }));

import {
  AIAbortedError, AIFailoverError, HEDGE_AFTER_MS, QUICK_SYLLABUS_TOTAL_MS, STARTER_TOTAL_MS, STREAM_STALL_MS, RPM_LIMITS, aiPacer,
  clearCooldowns, fetchQuickSyllabus, generateQuestions, resetKeyStates, resetPacingForTests,
} from './aiService';
import { allowsBackground, countFreeRequest, freeAllowance, resetAiBudgetForTests, setFreeAllowance } from './aiBudget';
import { isSlow, resetModelHealthForTests, SLOW_FOR_MS } from './modelHealth';
import { JsonObjectStream } from './jsonStream';
import { combineStarters, planExam } from './examPlan';
import { startQuestionStream } from './questionStream';
import { latestPaper, paperKey, preparedPaper, resetPaperCacheForTests, savePaper } from './paperCache';
import { nextPracticeTopic, preparePapers, preparePractice, slotsToPrepare } from './paperPrep';
import { slotTopic } from './study/progression';
import type { StudySlot } from './study/timetable';

const KEY = 'sk-or-test-000126';
const prefs = {
  language: 'English', className: 'Graduate', examType: 'SSC CGL', ignoreSystemKeys: true,
  apiKeys: [{ provider: 'openrouter', key: KEY }], aiConfig: { provider: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free' },
} as unknown as UserPreferences;
const topic = { id: 't1', name: 'Percentages', description: '', section: 'Quant' };
let n = 0;
const item = (extra = {}) => ({ kind: 'mcq', category: 'x', concept: 'c', text: `What is question ${++n}?`, options: ['alpha', 'beta', 'gamma', 'delta'], correctAnswer: 0, answer: 'alpha', explanation: 'e', difficulty: 'Easy', ...extra });
const good = (count: number, extra = {}) => JSON.stringify(Array.from({ length: count }, () => item(extra)));
const syllabus = {
  title: 'SSC CGL', examInfo: '', examPattern: '', totalQuestions: '100', duration: '60 minutes',
  sections: ['Quant', 'English', 'Reasoning', 'GK'].map((name, i) => ({ name, questionCount: 25, topics: [{ id: `t${i + 1}`, name: `${name} basics`, description: '' }] })),
} as unknown as SyllabusData;
const syllabusReply = JSON.stringify({ ...syllabus, sections: syllabus.sections });
/** A streamed reply: the text in pieces, `gap` ms apart; `stallAfter` pieces and then silence. */
const streamed = (text: string, pieces = 10, gap = 100, stallAfter = Infinity) => async function* () {
  for (let i = 0; i < pieces; i++) {
    if (i >= stallAfter) await new Promise(() => {});
    yield { choices: [{ delta: { content: text.slice(Math.floor(i * text.length / pieces), Math.floor((i + 1) * text.length / pieces)) } }] };
    await new Promise(r => setTimeout(r, gap));
  }
};
/** Runs to the end on fake time; returns how long it took. */
const timed = async (run: () => Promise<any>, max = 300000) => {
  const t0 = Date.now();
  let end = 0, value: any, error: any;
  run().then(v => { value = v; }, e => { error = e; }).finally(() => { end = Date.now(); });
  while (!end && Date.now() - t0 < max) await vi.advanceTimersByTimeAsync(500);
  return { ms: end - t0, value, error };
};
const starters = (extra = {}) => generateQuestions(topic, prefs, 2, null, 'Quant', { fast: true, timeoutMs: 30000, ...extra });
const hangFirst = (count: number, then: (p: any) => any) => {
  const seen: string[] = [];
  h.reply = p => { if (!seen.includes(p.model)) seen.push(p.model); return seen.indexOf(p.model) < count ? 'hang' : then(p); };
};

beforeEach(() => {
  localStorage.clear(); resetKeyStates(); resetPacingForTests(); resetModelHealthForTests(); resetAiBudgetForTests();
  h.calls.length = 0; h.reply = () => 'hang'; RPM_LIMITS.enabled = false;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); RPM_LIMITS.enabled = false; });

describe('hung models', () => {
  it('another model is asked after 8 seconds, and the slow one is cancelled when it answers', async () => {
    vi.useFakeTimers();
    hangFirst(1, () => good(2));
    const r = await timed(starters);
    expect(r.value).toHaveLength(2);
    expect(r.ms).toBeLessThanOrEqual(HEDGE_AFTER_MS + 500);
    expect(h.calls).toHaveLength(2);
    expect(h.calls[0].aborted).toBe(true);
  });

  it('two hung models cost under 20 seconds, and later requests skip them', async () => {
    vi.useFakeTimers();
    hangFirst(2, () => good(2));
    expect((await timed(starters)).ms).toBeLessThanOrEqual(2 * HEDGE_AFTER_MS + 500);
    const hung = h.calls[0].params.model;
    expect(isSlow({ provider: 'openrouter', model: hung })).toBe(true);
    h.calls.length = 0;
    // The first of them is known to hang, so at most the second is met again.
    expect((await timed(starters)).ms).toBeLessThanOrEqual(HEDGE_AFTER_MS + 500);
    expect(h.calls.map(c => c.params.model)).not.toContain(hung);
    await vi.advanceTimersByTimeAsync(SLOW_FOR_MS);
    expect(isSlow({ provider: 'openrouter', model: hung })).toBe(false);
  });

  it('a new exam with two hung models: syllabus and first question in under 40 seconds (was 130)', async () => {
    vi.useFakeTimers();
    hangFirst(2, p => (JSON.stringify(p.messages).includes('official paper structure') ? streamed(syllabusReply, 10, 1000) : streamed(good(2), 10, 1000)));
    const t0 = Date.now();
    let firstAt = 0;
    const r = await timed(async () => {
      await fetchQuickSyllabus(prefs);
      return starters({ onQuestion: () => { firstAt ||= Date.now(); } });
    });
    expect(r.error).toBeUndefined();
    expect(firstAt - t0).toBeLessThan(40000);
  });

  it('when nothing answers, the wait is capped and at most three models run at once', async () => {
    vi.useFakeTimers();
    let peak = 0;
    h.reply = () => { peak = Math.max(peak, h.calls.filter(c => !c.aborted).length); return 'hang'; };
    const r = await timed(starters);
    expect(r.error).toBeInstanceOf(AIFailoverError);
    expect(r.ms).toBeLessThanOrEqual(STARTER_TOTAL_MS + 500);
    expect(peak).toBeLessThanOrEqual(3);
    expect(h.calls.every(c => c.aborted)).toBe(true);
    const s = await timed(() => fetchQuickSyllabus(prefs));
    expect(s.error).toBeInstanceOf(AIFailoverError);
    expect(s.ms).toBeLessThanOrEqual(QUICK_SYLLABUS_TOTAL_MS + 500);
  });

  it('a model that has started writing is not raced', async () => {
    vi.useFakeTimers();
    h.reply = () => streamed(good(2), 10, 2000);
    const r = await timed(starters);
    expect(r.value).toHaveLength(2);
    expect(r.ms).toBeGreaterThan(HEDGE_AFTER_MS * 2);
    expect(h.calls).toHaveLength(1);
  });

  it('leaving cancels every model at once', async () => {
    vi.useFakeTimers();
    const ctl = new AbortController();
    const p = starters({ signal: ctl.signal }).catch(e => e);
    await vi.advanceTimersByTimeAsync(HEDGE_AFTER_MS + 100);
    expect(h.calls).toHaveLength(2);
    ctl.abort();
    expect(await p).toBeInstanceOf(AIAbortedError);
    expect(h.calls.every(c => c.aborted)).toBe(true);
  });

  it('waiting for the per-minute limit does not use up the time limit', async () => {
    vi.useFakeTimers();
    RPM_LIMITS.enabled = true;
    h.reply = () => good(2);
    for (let i = 0; i < 20; i++) await aiPacer.acquire(`openrouter:free:${KEY.slice(-6)}`, 20);
    const r = await timed(() => generateQuestions(topic, prefs, 2, null, 'Quant', { timeoutMs: 30000 }));
    expect(r.value).toHaveLength(2);
    expect(h.calls).toHaveLength(1);
  });

  it("a used-up day isn't tried again until the student taps Retry", async () => {
    h.reply = () => Object.assign(new Error('Rate limit exceeded: free-models-per-day'), { status: 429 });
    await expect(starters()).rejects.toBeInstanceOf(AIFailoverError);
    const spent = h.calls.length;
    await expect(starters()).rejects.toBeInstanceOf(AIFailoverError);
    expect(h.calls).toHaveLength(spent);
    expect(freeAllowance(KEY).remaining).toBe(0);
    clearCooldowns();
    h.reply = () => good(2);
    expect(await starters()).toHaveLength(2);
  });
});

describe('questions while they are written', () => {
  it('finds finished objects whatever the chunking', () => {
    const items = [{ a: 'x } ] "q" \\', b: [1, { c: 2 }] }, { a: 'two' }];
    for (const text of [JSON.stringify(items), 'Here you go:\n```json\n' + JSON.stringify({ questions: items }) + '\n```']) {
      for (const size of [1, 3, 7, 1000]) {
        const s = new JsonObjectStream();
        const out: any[] = [];
        for (let i = 0; i < text.length; i += size) out.push(...s.push(text.slice(i, i + size)));
        expect(out).toEqual(items);
      }
    }
  });

  it('starters use short thinking and streaming, and each question is handed over once', async () => {
    h.reply = () => streamed(good(3), 30, 1);
    const shown: Question[] = [];
    const all = await generateQuestions(topic, prefs, 3, null, 'Quant', { fast: true, onQuestion: q => shown.push(q) });
    expect(h.calls[0].params.reasoning).toEqual({ effort: 'low' });
    expect(h.calls[0].params.stream).toBe(true);
    expect(shown).toHaveLength(3);
    expect(all.map(q => q.text)).toEqual(shown.map(q => q.text));
  });

  it('a reply that stops half-way keeps the questions already shown', async () => {
    vi.useFakeTimers();
    h.reply = () => streamed(good(4), 20, 10, 12);
    const shown: Question[] = [];
    const r = await timed(() => generateQuestions(topic, prefs, 4, null, 'Quant', { fast: true, timeoutMs: 40000, onQuestion: q => shown.push(q) }));
    expect(shown.length).toBeGreaterThan(0);
    expect(r.value).toHaveLength(shown.length);
    expect(r.ms).toBeLessThanOrEqual(STREAM_STALL_MS + 1000);
  });

  it('four sections share one starter request; the rest of the plan is unchanged', () => {
    const jobs = planExam(true, syllabus).jobs;
    const joined = combineStarters(jobs);
    expect(jobs.filter(j => j.starter)).toHaveLength(4);
    expect(joined.filter(j => j.starter)).toHaveLength(1);
    expect(joined.length).toBe(jobs.length - 3);
    expect(joined.reduce((a, j) => a + j.count, 0)).toBe(100);
  });

  it('a shared request puts each question in its section and asks again only for what is missing', async () => {
    const got: Question[] = [];
    const asked: any[] = [];
    let pending = -1;
    await new Promise<void>(done => {
      startQuestionStream({
        jobs: [{ section: 'Quant', count: 4, starter: true, split: [{ section: 'Quant', count: 2 }, { section: 'English', count: 2 }] }],
        generate: async (job, ctx) => {
          asked.push(job);
          if ((job as { topUp?: boolean }).topUp) return [item({ section: undefined })] as any;
          const first = item({ section: 'english' }) as any;
          ctx.onQuestion(first); // streamed
          return [first, item({ section: 'Quant' }), item({ section: 'Quant' }), item({ section: 'Quant' })] as any;
        },
      }, { onQuestions: b => got.push(...b), onProgress: p => { pending = p.pending; if (asked.length === 2 && !p.pending) done(); }, onFatal: () => done() });
    });
    expect(pending).toBe(0);
    expect(got.map(q => q.section).sort()).toEqual(['English', 'English', 'Quant', 'Quant']);
    expect(new Set(got.map(q => q.id)).size).toBe(4);
    expect(asked[1]).toMatchObject({ section: 'English', count: 1 });
  });
});

describe('the rest of the paper', () => {
  it('waits for the first question, then starts without waiting for the whole starter', async () => {
    const log: string[] = [];
    let finish = () => {};
    const s = startQuestionStream({
      jobs: [{ section: 'Quant', count: 2, starter: true }, { section: 'Quant', count: 10 }],
      generate: async (job, ctx) => {
        log.push(`start ${job.count}`);
        if (!job.starter) return new Promise<Question[]>(() => {});
        await Promise.resolve(); await Promise.resolve();
        expect(log).toEqual(['start 2']);
        ctx.onQuestion(item() as any);
        await new Promise<void>(r => { finish = r; });
        return [];
      },
    }, { onQuestions: () => {}, onFatal: () => {} });
    await new Promise(r => setTimeout(r, 5));
    expect(log).toEqual(['start 2', 'start 10']);
    s.cancel(); finish();
  });
});

describe('the free daily allowance', () => {
  it('background work leaves 40% of the day for the student', () => {
    setFreeAllowance(KEY, 29, 50);
    expect(allowsBackground(KEY)).toBe(true);
    countFreeRequest(KEY);
    expect(freeAllowance(KEY)).toEqual({ used: 30, limit: 50, remaining: 20 });
    expect(allowsBackground(KEY)).toBe(false);
  });

  it('starts again at midnight UTC and never stores the whole key', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T23:59:00Z'));
    setFreeAllowance(KEY, 50, 50);
    expect(localStorage.getItem('edu_quest_ai_budget')).not.toContain(KEY);
    vi.setSystemTime(new Date('2026-12-23T00:01:00Z'));
    expect(freeAllowance(KEY).remaining).toBe(50);
  });

  it('no second model is started when the day is nearly used up', async () => {
    vi.useFakeTimers();
    setFreeAllowance(KEY, 46, 50);
    hangFirst(1, () => good(2));
    const r = await timed(starters);
    expect(r.ms).toBeGreaterThanOrEqual(30000);
    expect(h.calls).toHaveLength(2);
  });
});

describe('papers prepared ahead', () => {
  const now = new Date(2026, 11, 22, 9, 0).getTime();
  const slot = (id: string, extra: Partial<StudySlot> = {}): StudySlot => ({
    id, topic: 'Quant basics', mode: 'practice', time: '18:00', repeat: { kind: 'daily' }, durationMinutes: 30, enabled: true, createdAt: 1, updatedAt: 1, ...extra,
  });
  const input = (extra = {}) => ({ prefs, syllabus, slots: [slot('a')], progress: [], weak: [], signal: new AbortController().signal, gapMs: 0, ...extra });
  beforeEach(() => { resetPaperCacheForTests(); vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline')); });

  it("picks this exam's practice alarms of the next two days, nearest first", () => {
    const slots = [
      slot('late', { time: '20:00' }), slot('soon', { time: '10:00' }), slot('off', { enabled: false }), slot('mock', { mode: 'mock' }),
      slot('other', { examType: 'NEET' }), slot('far', { repeat: { kind: 'interval', everyDays: 30, startDate: '2026-12-21' } }),
    ];
    expect(slotsToPrepare(slots, 'SSC CGL', now).map(s => s.id)).toEqual(['soon', 'late']);
    expect(slotTopic(slot('a'), syllabus).id).toBe('t1');
    expect(slotTopic(slot('a', { topic: 'English' }), syllabus).id).toBe('section-English');
    expect(slotTopic(slot('a', { topic: 'My notes' }), syllabus).id).toBe('slot-a');
  });

  it('writes the alarm paper, five practice sets and the mock starters, once', async () => {
    h.reply = p => {
      const text = p.messages[0].content as string;
      const sections = [...text.matchAll(/^- "(.+)": 2$/gm)].map(m => m[1]);
      return sections.length ? JSON.stringify(sections.flatMap(s => [item({ section: s }), item({ section: s })])) : good(10);
    };
    const progress = [{ topicId: 't2', lastPracticed: 5, masteryLevel: 40, attempts: 1 }, { topicId: 'gone', lastPracticed: 9, masteryLevel: 1, attempts: 1 }];
    expect(nextPracticeTopic(syllabus, progress)?.id).toBe('t2');
    // Four topics: a set for each and a second one for the first, plus one request for the mock starters.
    expect(await preparePapers(input({ progress }))).toBe('full');
    expect(h.calls).toHaveLength(6);
    const paper = await preparedPaper(paperKey(prefs, 'practice', 't1'));
    expect(paper).toMatchObject({ prepared: true, complete: true, attempts: 0 });
    expect(paper!.questions).toHaveLength(10);
    expect(paper!.questions.every(q => (q.section || '') === paper!.sections[0].name)).toBe(true);
    expect(await preparedPaper(paperKey(prefs, 'practice', 't2'))).toBeTruthy();
    expect(await latestPaper(paperKey(prefs, 'practice', 't1'))).toBeNull(); // not shown as "you have a saved paper"
    await preparePapers(input({ progress }));
    expect(h.calls).toHaveLength(6);
  });

  it("keeps a half-done paper, and stops at the student's reserve", async () => {
    h.reply = () => good(10);
    const key = paperKey(prefs, 'practice', 't1');
    await savePaper({ id: 'p', key, title: topic.name, mode: 'practice', sections: [{ name: 'Quant', planned: 10 }], durationSeconds: 900, questions: [item() as any], complete: false, createdAt: 1, updatedAt: 1, attempts: 0 });
    expect(await preparePractice(prefs, syllabus, topic, [])).toBe(false);
    setFreeAllowance(KEY, 30, 50);
    await preparePapers(input({ slots: [slot('b', { topic: 'English' })] }));
    expect(h.calls).toHaveLength(0);
  });
});
