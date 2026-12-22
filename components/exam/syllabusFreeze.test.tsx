/** 1.0.26: the detailed syllabus arriving in the background must not restart a paper that is being written. */
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const generate = vi.hoisted(() => vi.fn());
vi.mock('../../services/aiService', async orig => ({ ...(await orig<any>()), generateQuestions: generate }));
import Quiz from '../Quiz';

const syllabus = (count: number): any => ({ title: 'SSC CGL', examInfo: '', totalQuestions: String(count), sections: [{ name: 'Quant', questionCount: count, topics: [] }] });

describe('a paper being written', () => {
  it('keeps its questions when the syllabus is updated', async () => {
    generate.mockImplementation(async (_t: any, _p: any, count: number) => Array.from({ length: count }, (_, i) => ({
      id: `q${i}`, text: `Question ${generate.mock.calls.length}-${i}`, options: ['alpha', 'beta', 'gamma', 'delta'], correctAnswer: 0, explanation: 'e', difficulty: 'Easy' })));
    const props = { prefs: { language: 'English', className: 'x', examType: 'SSC CGL' } as any, isMock: true, onComplete: () => {}, onCancel: () => {} };
    const { rerender } = render(<Quiz {...props} syllabus={syllabus(12)} />);
    expect(await screen.findByText('Question 1-0')).toBeTruthy();
    const calls = generate.mock.calls.length;
    await act(async () => { rerender(<Quiz {...props} syllabus={syllabus(20)} />); await new Promise(r => setTimeout(r, 20)); });
    expect(screen.getByText('Question 1-0')).toBeTruthy();
    expect(generate.mock.calls.length).toBe(calls);
  });
});
