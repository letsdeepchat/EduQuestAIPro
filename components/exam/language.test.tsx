import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { ExamPaperView } from './ExamPaperView';
import { choose } from '../../src/test/selectMenu';
import { clearTranslationsForTests, translateQuestions, translated } from '../../services/translate';
import { normalizeSyllabus, mergeSyllabusDetails } from '../../services/syllabus';
import type { Question, UserPreferences } from '../../types';

const chat = vi.fn();
vi.mock('../../services/aiService', async importOriginal => ({ ...(await importOriginal<any>()), chatComplete: (...args: any[]) => chat(...args) }));

const prefs: UserPreferences = { language: 'English', className: '10', examType: 'Board' };
const q = (id: string, text: string): Question => ({ id, text, options: ['Red', 'Blue', 'Green', 'White'], correctAnswer: 1, explanation: 'The sky scatters blue light.', difficulty: 'Easy' });
const Q1 = q('q1', 'What colour is the sky?');
const Q2 = q('q2', 'What colour is grass?');
const hindi = JSON.stringify({ items: [
  { i: 0, text: 'आकाश का रंग क्या है?', options: ['लाल', 'नीला', 'हरा', 'सफ़ेद'], explanation: 'आकाश नीला प्रकाश बिखेरता है।' },
  { i: 1, text: 'घास का रंग क्या है?', options: ['लाल', 'नीला', 'हरा', 'सफ़ेद'], explanation: 'क्लोरोफिल।' },
] });

beforeEach(() => { chat.mockReset(); clearTranslationsForTests(); });

describe('question translation', () => {
  it('translates a batch in one request and never asks twice', async () => {
    chat.mockResolvedValue(hindi);
    await translateQuestions(prefs, [Q1, Q2], 'Hindi');
    expect(chat).toHaveBeenCalledTimes(1);
    expect(translated(Q1, 'Hindi')).toMatchObject({ text: 'आकाश का रंग क्या है?', options: ['लाल', 'नीला', 'हरा', 'सफ़ेद'], correctAnswer: 1 });
    await translateQuestions(prefs, [Q1, Q2], 'Hindi');
    expect(chat).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('edu_quest_translations')).toContain('आकाश');
  });

  it('ignores a translation that changes the number of options', async () => {
    chat.mockResolvedValue(JSON.stringify({ items: [{ i: 0, text: 'x', options: ['a', 'b'] }] }));
    await expect(translateQuestions(prefs, [Q1], 'Hindi')).rejects.toThrow();
    expect(translated(Q1, 'Hindi')).toBeNull();
  });

  it('switches language mid-test, keeps answers and reuses the cache', async () => {
    let resolve!: (v: string) => void;
    chat.mockReturnValue(new Promise<string>(r => { resolve = r; }));
    const onSubmit = vi.fn();
    render(<ExamPaperView title="Mock" mode="exam" sections={[{ name: '', planned: 2 }]} questions={[Q1, Q2]} pending={0} failed={0}
      onRetryFailed={() => {}} durationSeconds={120} prefs={prefs} onSubmit={onSubmit} onExit={() => {}} />);
    choose('Question language', 'Hindi');
    expect(screen.getByText('Translating into Hindi…')).toBeInTheDocument();
    expect(screen.getByText('What colour is the sky?')).toBeInTheDocument();
    await act(async () => { resolve(hindi); });
    await waitFor(() => expect(screen.getByText('आकाश का रंग क्या है?')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('radio', { name: 'Option B' }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByText('घास का रंग क्या है?')).toBeInTheDocument();
    choose('Question language', 'English');
    expect(screen.getByText('What colour is grass?')).toBeInTheDocument();
    expect(chat).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Submit' }).pop()!);
    expect(onSubmit.mock.calls[0][0].answers).toEqual([1, null]);
    expect(onSubmit.mock.calls[0][0].questions[0].text).toBe('What colour is the sky?');
  });
});

describe('official marking', () => {
  it('reads marks per right and wrong answer from the syllabus', () => {
    const base = { sections: [{ name: 'GS', topics: [{ name: 'Polity' }] }] };
    expect(normalizeSyllabus({ ...base, marksPerCorrect: 2, marksPerWrong: -0.66 }).marking).toEqual({ correct: 2, wrong: 0.66 });
    expect(normalizeSyllabus({ ...base, marksPerCorrect: '4', marksPerWrong: '1' }).marking).toEqual({ correct: 4, wrong: 1 });
    expect(normalizeSyllabus({ ...base, marksPerCorrect: 1, marksPerWrong: 0 }).marking).toEqual({ correct: 1, wrong: 0 });
    expect(normalizeSyllabus(base).marking).toBeUndefined();
    const quick = normalizeSyllabus({ ...base, marksPerCorrect: 1 });
    expect(mergeSyllabusDetails(quick, normalizeSyllabus({ ...base, marksPerCorrect: 2, marksPerWrong: 0.5 })).marking).toEqual({ correct: 2, wrong: 0.5 });
  });
});
