import { describe, it, expect, beforeEach } from 'vitest';
import { findWeakConcepts, focusFor } from './weakAreas';
import { listLocalPapers, saveLocalPaper, deleteLocalPaper, makeLocalPaper, resetLocalHistoryForTests, type LocalExamPaper } from './localHistory';
import { buildQuestionPrompt, normalizeQuestion } from './aiService';
import type { Question, UserPreferences } from '../types';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 3);
const q = (id: string, concept: string, section: string, correctAnswer = 0): Question => ({
  id, text: `${concept}?`, options: ['a', 'b', 'c', 'd'], correctAnswer, explanation: 'x', difficulty: 'Medium', concept, section,
});
const paper = (over: Partial<LocalExamPaper> & Pick<LocalExamPaper, 'questions' | 'userAnswers'>): LocalExamPaper => ({
  id: `local-${Math.random()}`, createdAt: new Date(NOW).toISOString(), timestamp: NOW, examType: 'SSC CGL', mode: 'mock',
  score: 0, total: over.questions.length, accuracy: 0, ...over,
});

describe('weak areas from papers saved on the device', () => {
  it('ranks concepts by recent wrong and skipped answers, and counts marked-but-right as half a miss', () => {
    const papers = [paper({
      questions: [q('1', 'Successive discounts', 'Quant'), q('2', 'Successive discounts', 'Quant'), q('3', 'Synonyms', 'English'), q('4', 'Coding-decoding', 'Reasoning'), q('5', 'Ratio', 'Quant')],
      userAnswers: [1, null, 2, 0, 0],
      marked: ['4'],
    })];
    const weak = findWeakConcepts(papers, { examType: 'ssc cgl', now: NOW });
    expect(weak.map(w => w.concept)).toEqual(['Successive discounts', 'Synonyms', 'Coding-decoding']);
    expect(weak[0]).toMatchObject({ misses: 2, seen: 2, section: 'Quant' });
    // Right answers without doubt are not weak.
    expect(weak.some(w => w.concept === 'Ratio')).toBe(false);
  });

  it('lets a later right answer and older mistakes fade', () => {
    const old = paper({ timestamp: NOW - 60 * DAY, questions: [q('1', 'Synonyms', 'English')], userAnswers: [3] });
    const fixed = paper({ timestamp: NOW - DAY, questions: [q('2', 'Synonyms', 'English')], userAnswers: [0] });
    expect(findWeakConcepts([old, fixed], { now: NOW })).toEqual([]);
    expect(findWeakConcepts([paper({ questions: [q('3', 'Synonyms', 'English')], userAnswers: [2] })], { now: NOW })).toHaveLength(1);
  });

  it('ignores questions the student never opened when a paper is submitted early', () => {
    const p = paper({ questions: [q('1', 'Idioms', 'English'), q('2', 'Synonyms', 'English')], userAnswers: [null, null], seen: ['1'] });
    expect(findWeakConcepts([p], { now: NOW }).map(w => w.concept)).toEqual(['Idioms']);
  });

  it('keeps other exams out and picks concepts per section', () => {
    const papers = [
      paper({ questions: [q('1', 'Kinematics', 'Physics')], userAnswers: [1], examType: 'JEE Main' }),
      paper({ questions: [q('2', 'Percentages', 'Quant'), q('3', 'Idioms', 'English')], userAnswers: [1, 1] }),
    ];
    const weak = findWeakConcepts(papers, { examType: 'SSC CGL', now: NOW });
    expect(weak.map(w => w.concept).sort()).toEqual(['Idioms', 'Percentages']);
    expect(focusFor(weak, 'English')).toEqual(['Idioms']);
    expect(focusFor(weak).sort()).toEqual(['Idioms', 'Percentages']);
  });
});

describe('revision in the question prompt', () => {
  const prefs: UserPreferences = { language: 'English', className: 'Graduation', examType: 'SSC CGL' };
  const topic = { id: 't', name: 'Mock', description: '', section: 'Mock' };

  it('asks for revision questions on past mistakes and a balanced difficulty mix', () => {
    const prompt = buildQuestionPrompt(topic, prefs, 5, null, 'Quant', [], ['Successive discounts', 'Ratio']);
    expect(prompt).toContain('"Successive discounts", "Ratio"');
    expect(prompt).toMatch(/about a third of the questions/);
    expect(prompt).toMatch(/"revision": true/);
    expect(prompt).toMatch(/one third each Easy, Medium and Hard/);
    expect(buildQuestionPrompt(topic, prefs, 5, null, 'Quant')).not.toMatch(/Revision:/);
  });

  it('keeps the concept and revision flag from the reply', () => {
    const out = normalizeQuestion({ text: 'Q?', options: ['a', 'b', 'c', 'd'], correctAnswer: 1, concept: 'Successive discounts', revision: true }, 0)!;
    expect(out.concept).toBe('Successive discounts');
    expect(out.revision).toBe(true);
    expect(normalizeQuestion({ text: 'Q?', options: ['a', 'b', 'c', 'd'], correctAnswer: 1 }, 0)!.revision).toBeUndefined();
  });
});

describe('papers saved on the device', () => {
  beforeEach(() => { localStorage.clear(); resetLocalHistoryForTests(); });

  it('saves full papers with answers and marked questions, newest first, and deletes them', async () => {
    const a = makeLocalPaper({ examType: 'SSC CGL', mode: 'mock', score: 1, total: 2, questions: [q('1', 'A', 'Quant'), q('2', 'B', 'Quant')], userAnswers: [0, null], marked: ['2'], timestamp: NOW - 1000 });
    const b = makeLocalPaper({ examType: 'SSC CGL', mode: 'practice', score: 2, total: 2, questions: [q('3', 'C', 'Quant'), q('4', 'D', 'Quant')], userAnswers: [0, 0], timestamp: NOW });
    expect(a.accuracy).toBe(50);
    expect(a.id).toMatch(/^local-/);
    await saveLocalPaper(a);
    await saveLocalPaper(b);
    const list = await listLocalPapers();
    expect(list.map(p => p.id)).toEqual([b.id, a.id]);
    expect(list[1].marked).toEqual(['2']);
    expect(list[1].questions[0].explanation).toBe('x');
    await deleteLocalPaper(a.id);
    expect((await listLocalPapers()).map(p => p.id)).toEqual([b.id]);
  });
});
