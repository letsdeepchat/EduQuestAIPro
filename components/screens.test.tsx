import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ReviewScreen from './ReviewScreen';
import { attemptTrend, filterIndices, formatDuration, nextMistakeIndex, reviewStats } from './review/reviewModel';
import type { Question, UserPreferences } from '../types';

vi.mock('./review/reviewPdf', () => ({ downloadReviewPdf: vi.fn().mockResolvedValue(undefined) }));
const chat = vi.fn();
vi.mock('../services/aiService', async importOriginal => ({ ...(await importOriginal<any>()), chatComplete: (...args: any[]) => chat(...args) }));

const q = (i: number, section = 'Reasoning'): Question => ({
  id: `q${i}`, text: `Question ${i + 1}?`, options: ['a', 'b', 'c', 'd'], correctAnswer: 2, explanation: 'Because.', difficulty: 'Easy', section,
});
const questions = [q(0), q(1), q(2, 'English'), q(3, 'English')];
const answers = [2, 0, null, 1];

describe('review data', () => {
  it('counts, filters and finds the next mistake', () => {
    expect(reviewStats(questions, answers)).toEqual({ correct: 1, incorrect: 2, unanswered: 1 });
    expect(filterIndices(questions, answers, 'incorrect', 'all')).toEqual([1, 3]);
    expect(filterIndices(questions, answers, 'all', 'English')).toEqual([2, 3]);
    expect(nextMistakeIndex(questions, answers, 1)).toBe(3);
    expect(nextMistakeIndex(questions, answers, 3)).toBe(1);
    expect(nextMistakeIndex(questions, [2, 2, 2, 2], 0)).toBeNull();
    expect(attemptTrend(70, 2, 60)).toMatchObject({ type: 'improved', label: '+10% better' });
    expect(attemptTrend(70)).toMatchObject({ type: 'initial' });
    expect(formatDuration(443)).toBe('7m 23s');
    expect(formatDuration(120)).toBe('2m');
  });
});

describe('Review & Solutions screen', () => {
  const renderReview = () => render(<ReviewScreen questions={questions} userAnswers={answers} score={1} total={4} timeSpentSeconds={443} examType="UPSC CSE (IAS/IPS)" topicName="Full Mock" onBack={vi.fn()} />);

  it('shows the summary, filters by status and steps through questions', () => {
    renderReview();
    expect(screen.getByRole('heading', { name: 'Review & Solutions' })).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(screen.getByText('7m 23s')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Question 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Incorrect/ }));
    expect(screen.getByRole('article', { name: 'Question 2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByRole('article', { name: 'Question 4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled();
    // A palette cell outside the filter clears it.
    fireEvent.click(screen.getByRole('button', { name: 'Question 3: unanswered' }));
    expect(screen.getByRole('tab', { name: /All/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('article', { name: 'Question 3' })).toBeInTheDocument();
  });

  it('jumps to mistakes, lists all questions and exports the PDF', async () => {
    const { downloadReviewPdf } = await import('./review/reviewPdf');
    renderReview();
    fireEvent.click(screen.getByRole('button', { name: /Review 2 mistakes/ }));
    expect(screen.getByRole('article', { name: 'Question 2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /All Questions/ }));
    expect(screen.getAllByRole('article', { name: /^Question \d+$/ })).toHaveLength(4);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /PDF Report/ })); });
    expect(downloadReviewPdf).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ score: 1, total: 4, accuracy: 25 }));
  });
});

describe('AI Interview screen', () => {
  const prefs = { examType: 'UPSC CSE (IAS/IPS)', language: 'English', className: 'Graduation', apiKeys: [] } as unknown as UserPreferences;
  beforeEach(() => {
    chat.mockReset();
    localStorage.clear();
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], addEventListener() {}, speak: (u: any) => setTimeout(() => u.onend?.(), 1), cancel() {} }, configurable: true });
    (window as any).SpeechSynthesisUtterance = function (this: any, t: string) { this.text = t; };
  });

  it('renders the board data in pre-built cards and sends answers', async () => {
    const InterviewSession = (await import('./InterviewSession')).default;
    chat
      .mockResolvedValueOnce(JSON.stringify({ feedback: null, remark: 'Good morning.', question: 'Please introduce yourself.', topic: 'Background', guidance: '', closing: false }))
      .mockResolvedValueOnce(JSON.stringify({ feedback: { score: 68, summary: 'Clear start.', strengths: ['Concise'], improve: ['Add a public-service link'] }, remark: 'Thank you.', question: 'Why the IAS?', topic: 'Motivation', guidance: '', closing: false }));
    render(<InterviewSession prefs={prefs} onBack={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Record your answer' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Replay the question' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send response' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Begin interview/ }));
    expect(await screen.findByText('Please introduce yourself.')).toBeInTheDocument();
    expect(screen.getByText('Background')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'I am an engineer from Pune.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send response' }));
    const card = await screen.findByRole('region', { name: "Board's assessment" });
    expect(within(card).getByText('68/100')).toBeInTheDocument();
    expect(within(card).getByText('Add a public-service link')).toBeInTheDocument();
    expect(screen.getByText('Why the IAS?')).toBeInTheDocument();
    expect(screen.getByText(/Avg 68\/100/)).toBeInTheDocument();
    const history = chat.mock.calls[1][2];
    expect(history[history.length - 1]).toEqual({ role: 'user', text: 'I am an engineer from Pune.' });
  });

  it('asks for a hint and toggles mute', async () => {
    const InterviewSession = (await import('./InterviewSession')).default;
    chat
      .mockResolvedValueOnce(JSON.stringify({ question: 'Please introduce yourself.' }))
      .mockResolvedValueOnce(JSON.stringify({ guidance: 'Start with your name and work.', question: 'Please introduce yourself.' }));
    render(<InterviewSession prefs={prefs} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Begin interview/ }));
    await screen.findByText('Please introduce yourself.');
    fireEvent.click(screen.getByRole('button', { name: /Get a hint/ }));
    expect(await screen.findByText('Mentor tip')).toBeInTheDocument();
    expect(chat.mock.calls[1][2].at(-1).text).toMatch(/^\[HELP\]/);
    fireEvent.click(screen.getByRole('button', { name: 'Mute the interviewer' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unmute the interviewer' })).toHaveAttribute('aria-pressed', 'true'));
  });
});
