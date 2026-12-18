import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { Question, UserPreferences } from '../../types';

// Count how often the question card (question, options, solution) renders.
const renders = { card: 0 };
vi.mock('./QuestionCard', async orig => {
  const real: any = await orig();
  const Counted = (props: any) => { renders.card++; return React.createElement(real.QuestionCard, props); };
  return { ...real, QuestionCard: React.memo(Counted) };
});

const { ExamPaperView } = await import('./ExamPaperView');

const q = (id: string): Question => ({ id, text: `Question ${id}?`, options: ['3', '4', '5', '6'], correctAnswer: 1, explanation: 'x', difficulty: 'Easy' } as Question);
const prefs: UserPreferences = { language: 'English', className: '10', examType: 'Board' };

describe('Exam screen timer isolation (1.0.20)', () => {
  it('the countdown ticks without re-rendering the question card', () => {
    vi.useFakeTimers();
    const questions = Array.from({ length: 50 }, (_, i) => q(String(i + 1)));
    render(<ExamPaperView title="Mock" mode="exam" sections={[{ name: '', planned: 50 }]} questions={questions} pending={0} failed={0}
      onRetryFailed={() => {}} durationSeconds={3600} prefs={prefs} onSubmit={() => {}} onExit={() => {}} />);
    const before = renders.card;
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(screen.getByRole('timer', { name: 'Time left' })).toHaveTextContent('59:50');
    expect(renders.card - before).toBe(0);
    vi.useRealTimers();
  });

  it('switches Q1 to Q50 with one card render per step (timing is measured in the browser run)', () => {
    const questions = Array.from({ length: 50 }, (_, i) => q(String(i + 1)));
    render(<ExamPaperView title="Mock" mode="exam" sections={[{ name: '', planned: 50 }]} questions={questions} pending={0} failed={0}
      onRetryFailed={() => {}} durationSeconds={3600} prefs={prefs} onSubmit={() => {}} onExit={() => {}} />);
    for (let i = 0; i < 49; i++) {
      const before = renders.card;
      fireEvent.click(screen.getByRole('button', { name: /Next/ }));
      expect(renders.card - before).toBe(1);
    }
    expect(screen.getByText('Question 50?')).toBeInTheDocument();
  });
});
