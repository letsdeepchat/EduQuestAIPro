/** 1.0.24: translation batches run at most two at a time; a double tap on a Lens start runs once. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Question, UserPreferences } from '../types';

const chat = vi.fn();
const vision = vi.fn();
vi.mock('./aiService', async importOriginal => ({
  ...(await importOriginal<any>()),
  chatComplete: (...a: any[]) => chat(...a),
  visionComplete: (...a: any[]) => vision(...a),
}));

const { translateQuestions, clearTranslationsForTests, TRANSLATE_BATCH, TRANSLATE_CONCURRENCY } = await import('./translate');
const { startTextSolve, resetLensForTests, stopLensSession } = await import('./lensSession');

const prefs: UserPreferences = { language: 'English', className: '10', examType: 'Board' };
const q = (i: number): Question => ({ id: `q${i}`, text: `Question ${i}?`, options: ['a', 'b', 'c', 'd'], correctAnswer: 0, explanation: 'e', difficulty: 'Easy' });

beforeEach(() => { chat.mockReset(); vision.mockReset(); clearTranslationsForTests(); resetLensForTests(); });

describe('translation batches are bounded', () => {
  it(`runs at most ${TRANSLATE_CONCURRENCY} requests at once, and every batch still finishes`, async () => {
    const questions = Array.from({ length: TRANSLATE_BATCH * 5 }, (_, i) => q(i));
    let active = 0, peak = 0;
    chat.mockImplementation(async (_p: any, _s: any, history: any[]) => {
      active++; peak = Math.max(peak, active);
      await new Promise(r => setTimeout(r, 10));
      active--;
      const sent = JSON.parse(history[0].text.slice(history[0].text.lastIndexOf('\n[') + 1));
      return JSON.stringify({ items: sent.map((s: any) => ({ i: s.i, text: `T ${s.text}`, options: ['A', 'B', 'C', 'D'] })) });
    });
    await translateQuestions(prefs, questions, 'Hindi');
    expect(chat).toHaveBeenCalledTimes(5);
    expect(peak).toBe(TRANSLATE_CONCURRENCY);
  });

  it('one failed batch does not hide the others (allSettled), and the failure is reported', async () => {
    const questions = Array.from({ length: TRANSLATE_BATCH * 3 }, (_, i) => q(i));
    let n = 0;
    chat.mockImplementation(async (_p: any, _s: any, history: any[]) => {
      if (++n === 1) throw new Error('first batch failed');
      const sent = JSON.parse(history[0].text.slice(history[0].text.lastIndexOf('\n[') + 1));
      return JSON.stringify({ items: sent.map((s: any) => ({ i: s.i, text: `T ${s.text}`, options: ['A', 'B', 'C', 'D'] })) });
    });
    await expect(translateQuestions(prefs, questions, 'Hindi')).rejects.toThrow('first batch failed');
    expect(chat).toHaveBeenCalledTimes(3);
  });
});

describe('Lens: rapid double taps', () => {
  it('a second tap on the same start runs nothing new', async () => {
    vision.mockImplementation(() => new Promise(() => {})); // keeps the first run busy
    const text = 'Q1. What is 2+2? (a) 3 (b) 4 (c) 5 (d) 6';
    void startTextSolve(prefs, text);
    await Promise.resolve();
    void startTextSolve(prefs, text);
    await new Promise(r => setTimeout(r, 20));
    expect(vision.mock.calls.length).toBeLessThanOrEqual(1);
    stopLensSession();
  });
});
