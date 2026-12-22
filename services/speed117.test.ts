import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question, SyllabusData, UserPreferences } from '../types';

vi.mock('./aiService', async (orig) => {
  const real: any = await orig();
  return { ...real, generateQuestions: vi.fn(async (_t: any, _p: any, count: number, _s: any, section?: string, opts: any = {}) =>
    (opts.sections || [{ name: section, count }]).flatMap((s: any) => Array.from({ length: s.count }, (_, i) =>
      ({ id: `${s.name}-${i}`, text: `${s.name} q${i}`, options: ['a', 'b', 'c', 'd'], correctAnswer: 0, explanation: '', difficulty: 'Easy', section: s.name } as Question)))) };
});

import { fastFirst, OPENROUTER_FAST_MODEL, generateQuestions } from './aiService';
import { prefetchMockStarters, readyMockSections, takeMockStarter } from './mockPrefetch';

const prefs = { examType: 'SSC CGL', className: 'Graduate', language: 'English', ignoreSystemKeys: true, apiKeys: [{ provider: 'openrouter', key: 'sk-or-test-000117' }] } as UserPreferences;
const syllabus = {
  title: 'SSC CGL 2026', examInfo: '', examPattern: '', totalQuestions: '100', duration: '60 minutes',
  sections: [
    { name: 'Quant', questionCount: 25, topics: [{ id: 't1', name: 'Percentages', description: '' }] },
    { name: 'English', questionCount: 25, topics: [{ id: 't2', name: 'Grammar', description: '' }] },
  ],
} as unknown as SyllabusData;

beforeEach(() => { localStorage.clear(); vi.mocked(generateQuestions).mockClear(); });

describe('fast model tier (1.0.17)', () => {
  it("puts each provider's fastest model first and keeps the provider order", () => {
    const chain = fastFirst([
      { provider: 'google', model: 'gemini-3-pro-preview' },
      { provider: 'google', model: 'gemini-3-flash-preview' },
      { provider: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free' },
      { provider: 'openrouter', model: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free' },
    ] as any);
    expect(chain.map(c => c.model)).toEqual([
      'gemini-3-flash-preview', 'gemini-3-pro-preview',
      OPENROUTER_FAST_MODEL, 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', 'nvidia/nemotron-3.5-super-vl:free',
    ]);
  });
});

describe('mock test starters written ahead (1.0.17)', () => {
  it('writes the first questions of every section once and hands each out once', async () => {
    await prefetchMockStarters(prefs, syllabus);
    expect(readyMockSections(prefs, syllabus)).toBe(2);
    expect(vi.mocked(generateQuestions).mock.calls.every(c => c[5]?.fast === true)).toBe(true);
    const calls = vi.mocked(generateQuestions).mock.calls.length;
    expect(calls).toBe(1); // both sections in one request (1.0.26)
    await prefetchMockStarters(prefs, syllabus); // nothing missing: no new requests
    expect(vi.mocked(generateQuestions).mock.calls.length).toBe(calls);

    const quant = takeMockStarter(prefs, syllabus, 'Quant', 2);
    expect(quant?.map(q => q.section)).toEqual(['Quant', 'Quant']);
    expect(takeMockStarter(prefs, syllabus, 'Quant', 2)).toBeNull();
    expect(takeMockStarter({ ...prefs, examType: 'NEET' }, syllabus, 'English', 2)).toBeNull();
  });
});

describe('web alarms ring on time (1.0.17)', () => {
  it('fires within a second of the set time, not on a 30-second poll', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 8, 9, 59, 50));
    const { syncAlarms, onAlarmAction } = await import('./study/alarms');
    const off = onAlarmAction(() => {});
    await syncAlarms([{ id: 's1', topic: 'Quant', mode: 'practice', time: '10:00', repeat: { kind: 'daily' }, durationMinutes: 30, enabled: true, createdAt: 1, updatedAt: 1 }], 10);
    vi.advanceTimersByTime(9000);
    expect(localStorage.getItem('eq_web_alarm_fired')).toBeNull();
    vi.advanceTimersByTime(1200);
    expect(localStorage.getItem('eq_web_alarm_fired')).toBe(`s1@${new Date(2026, 11, 8, 10, 0).getTime()}`);
    off();
    vi.useRealTimers();
  });
});
