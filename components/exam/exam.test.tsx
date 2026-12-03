import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { formatMathText } from './mathText';
import { OptionList } from './OptionList';
import { QuestionCard } from './QuestionCard';
import { ExamPaperView } from './ExamPaperView';
import { explanationFlavour } from './ReasoningExplanationDrawer';
import { layoutPaper } from './paperLayout';
import type { Question, UserPreferences } from '../../types';

const q = (over: Partial<Question> = {}): Question => ({
  id: over.id || 'q1',
  text: 'What is 2 + 2?',
  options: ['3', '4', '5', '6'],
  correctAnswer: 1,
  explanation: '2 + 2 = 4',
  difficulty: 'Easy',
  ...over,
});
const prefs: UserPreferences = { language: 'English', className: '10', examType: 'Board' };

describe('formatMathText', () => {
  it('turns LaTeX left in by the model into readable text', () => {
    expect(formatMathText('$x^2 + y^{2} = r^2$')).toBe('x² + y² = r²');
    expect(formatMathText('\\frac{1}{2} \\times 4')).toBe('1/2 × 4');
    expect(formatMathText('\\sqrt{16} \\leq 5')).toBe('√16 ≤ 5');
    expect(formatMathText('H_2O and 30^\\circ')).toBe('H₂O and 30°');
    expect(formatMathText('x^10')).toBe('x¹⁰');
  });

  it('leaves ordinary text, money and sets alone', () => {
    expect(formatMathText('It costs $5 and $7.')).toBe('It costs $5 and $7.');
    expect(formatMathText('A = {1, 2, 3}')).toBe('A = {1, 2, 3}');
    expect(formatMathText('**Bold** idea')).toBe('Bold idea');
  });
});

describe('OptionList', () => {
  it('reports the tapped option', () => {
    const onSelect = vi.fn();
    render(<OptionList options={['a', 'b', 'c', 'd']} selected={null} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Option C' }));
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it('marks the right and wrong answers when revealed', () => {
    render(<OptionList options={['a', 'b', 'c', 'd']} selected={0} correct={1} reveal locked />);
    expect(screen.getByText('Correct answer')).toBeInTheDocument();
    expect(screen.getByText('Your answer')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Option A' })).toBeDisabled();
  });
});

describe('QuestionCard', () => {
  it('shows the passage and the assertion/reason blocks', () => {
    render(<QuestionCard mode="exam" selected={null} question={q({ kind: 'passage', passage: 'Once upon a time.' })} />);
    expect(screen.getByText('Once upon a time.')).toBeInTheDocument();
    render(<QuestionCard mode="exam" selected={null} question={q({ id: 'q2', kind: 'assertion_reason', assertion: 'A holds', reason: 'R holds' })} />);
    expect(screen.getByText('Assertion (A)')).toBeInTheDocument();
    expect(screen.getByText('R holds')).toBeInTheDocument();
  });

  it('keeps the solution hidden in exam mode and shows it in practice once answered', () => {
    const { rerender } = render(<QuestionCard mode="exam" selected={1} question={q({ steps: ['Add 2 and 2'] })} />);
    expect(screen.queryByText('2 + 2 = 4')).not.toBeInTheDocument();
    rerender(<QuestionCard mode="practice" selected={1} question={q({ steps: ['Add 2 and 2'] })} />);
    expect(screen.getByText('2 + 2 = 4')).toBeInTheDocument();
    expect(screen.getByText('Add 2 and 2')).toBeInTheDocument();
  });

  it('shows the figure description when the figure cannot be drawn', () => {
    render(<QuestionCard mode="exam" selected={null} question={q({ diagramPrompt: 'A circle of radius 7 cm' })} />);
    expect(screen.getByText('A circle of radius 7 cm')).toBeInTheDocument();
  });

  it('labels the solution by subject', () => {
    expect(explanationFlavour({ category: 'Quantitative Aptitude' })).toBe('math');
    expect(explanationFlavour({ category: 'Logical Reasoning' })).toBe('reasoning');
    expect(explanationFlavour({ category: 'Chemistry' })).toBe('science');
    expect(explanationFlavour({ category: 'Current Affairs' })).toBe('general');
  });
});

describe('ExamPaperView', () => {
  const paper = [q({ id: 'a', text: 'First question?' }), q({ id: 'b', text: 'Second question?' })];
  const setup = (over: Partial<React.ComponentProps<typeof ExamPaperView>> = {}) => {
    const onSubmit = vi.fn();
    const utils = render(
      <ExamPaperView title="Mock" mode="exam" sections={[{ name: '', planned: 2 }]} questions={paper} pending={0} failed={0} onRetryFailed={() => {}}
        durationSeconds={600} prefs={prefs} onSubmit={onSubmit} onExit={() => {}} {...over} />,
    );
    return { onSubmit, ...utils };
  };

  it('shows only the exam essentials: title, Q n/N, timer, question, options and navigation', () => {
    setup();
    expect(screen.getByText('Mock')).toBeInTheDocument();
    expect(screen.getByText('Q 1/2')).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('10:00');
    expect(screen.getByRole('button', { name: /Previous/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Mark for Review/ })).toBeInTheDocument();
    expect(screen.queryByText(/gemini|openrouter|api key/i)).not.toBeInTheDocument();
  });

  it('moves between questions, marks for review and submits with answers in order', () => {
    const { onSubmit } = setup();
    fireEvent.click(screen.getByRole('radio', { name: 'Option B' }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByText('Second question?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Mark for Review/ }));
    expect(screen.getByRole('button', { name: /Marked/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByText('Submit exam?')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Submit' }).pop()!);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const result = onSubmit.mock.calls[0][0];
    expect(result.answers).toEqual([1, null]);
    expect(result.score).toBe(1);
    expect(result.total).toBe(2);
  });

  it('lets an exam answer be cleared by tapping it again', () => {
    setup();
    const b = screen.getByRole('radio', { name: 'Option B' });
    fireEvent.click(b);
    expect(b).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(b);
    expect(b).toHaveAttribute('aria-checked', 'false');
  });

  it('waits on the last loaded question while more are being written', () => {
    setup({ pending: 5, sections: [{ name: '', planned: 7 }] });
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByText('Q 2/7')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Loading/ })).toBeDisabled();
  });

  it('submits by itself when time runs out', () => {
    vi.useFakeTimers();
    const { onSubmit } = setup({ durationSeconds: 2 });
    act(() => { vi.advanceTimersByTime(3000); });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe('sections', () => {
  const A1 = q({ id: 'a1', text: 'Algebra one?', section: 'Maths' });
  const A2 = q({ id: 'a2', text: 'Algebra two?', section: 'Maths' });
  const B1 = q({ id: 'b1', text: 'Capital of France?', section: 'GK' });
  const plan = [{ name: 'Maths', planned: 3 }, { name: 'GK', planned: 2 }];

  it('gives every section a fixed range of numbers', () => {
    const paper = layoutPaper(plan, [B1, A1]);
    expect(paper.total).toBe(5);
    expect(paper.entries.map(e => `${e.question.id}:${e.number}`)).toEqual(['a1:1', 'b1:4']);
  });

  it('switches sections from the tabs, even before a section has questions', () => {
    const props = {
      title: 'Mock', mode: 'exam' as const, sections: plan, pending: 2, failed: 0, onRetryFailed: () => {},
      durationSeconds: 600, prefs, onSubmit: () => {}, onExit: () => {},
    };
    const { rerender } = render(<ExamPaperView {...props} questions={[A1, A2]} bySection={{ GK: { pending: 2, failed: 0 } }} />);
    expect(screen.getByRole('tab', { name: /Maths/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Q 1/5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /GK/ }));
    expect(screen.getByText(/Writing GK questions/)).toBeInTheDocument();
    // GK questions arrive: the waiting tab shows them straight away, numbered from 4.
    rerender(<ExamPaperView {...props} questions={[A1, A2, B1]} bySection={{ GK: { pending: 1, failed: 0 } }} />);
    expect(screen.getByText('Capital of France?')).toBeInTheDocument();
    expect(screen.getByText('Q 4/5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Maths/ }));
    expect(screen.getByText('Algebra one?')).toBeInTheDocument();
  });

  it('tells the loader which section the student is in', () => {
    const onSectionFocus = vi.fn();
    render(<ExamPaperView title="Mock" mode="exam" sections={plan} questions={[A1, B1]} pending={2} failed={0} onRetryFailed={() => {}}
      onSectionFocus={onSectionFocus} durationSeconds={600} prefs={prefs} onSubmit={() => {}} onExit={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: /GK/ }));
    expect(onSectionFocus).toHaveBeenLastCalledWith('GK');
  });
});
