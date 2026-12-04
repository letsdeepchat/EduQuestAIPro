import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SetupScreen from './SetupScreen';
import { ExamLoadingView } from './exam/ExamStatusViews';

describe('SetupScreen', () => {
  it('starts with nothing selected and shows the OR divider', () => {
    render(<SetupScreen onComplete={() => {}} />);
    expect((screen.getByLabelText(/Study Language/i) as HTMLSelectElement).value).toBe('');
    expect(screen.getByRole('option', { name: 'Select Language' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Select Standard / Class' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Select Target Exam' })).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: 'or' })).toHaveTextContent('OR');
  });

  it('asks for the missing choices instead of guessing them', () => {
    const onComplete = vi.fn();
    render(<SetupScreen onComplete={onComplete} />);
    fireEvent.click(screen.getByRole('button', { name: /Create Exam Paper/i }));
    expect(onComplete).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/Select your language, standard \/ class, target exam/);
  });

  it('researches from the dropdowns once all three are chosen', () => {
    const onComplete = vi.fn();
    render(<SetupScreen onComplete={onComplete} />);
    fireEvent.change(screen.getByLabelText(/Study Language/i), { target: { value: 'Hindi' } });
    fireEvent.change(screen.getByLabelText(/Current Class/i), { target: { value: 'Graduation' } });
    fireEvent.change(screen.getByLabelText(/Target Examination/i), { target: { value: 'SSC CGL' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Exam Paper/i }));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ language: 'Hindi', className: 'Graduation', examType: 'SSC CGL' }));
  });

  it('accepts a written prompt on its own', () => {
    const onComplete = vi.fn();
    render(<SetupScreen onComplete={onComplete} />);
    fireEvent.change(screen.getByLabelText(/Exam not in the list/i), { target: { value: 'Cambridge IGCSE Biology 2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Exam Paper/i }));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ examType: 'Cambridge IGCSE Biology 2026', language: 'English', className: 'General' }));
  });
});

describe('ExamLoadingView', () => {
  it('shows four stages and rotates briefing cards that mention past mistakes', () => {
    vi.useFakeTimers();
    render(<ExamLoadingView title="SSC CGL Mock" onCancel={() => {}} examName="SSC CGL" sectionCount={4} weakConcepts={['Successive discounts']} />);
    expect(screen.getByText('Researching official exam pattern')).toBeInTheDocument();
    expect(screen.getByText('Structuring 4 balanced sections')).toBeInTheDocument();
    expect(screen.getByText('Calibrating Easy / Medium / Hard mix')).toBeInTheDocument();
    expect(screen.getByText('Preparing starter questions')).toBeInTheDocument();
    expect(screen.getByText(/Organizing your paper into 4 focused sections/)).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(4500 * 3); });
    expect(screen.getByText(/revision questions on Successive discounts/)).toBeInTheDocument();
    vi.useRealTimers();
  });
});
