import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SetupScreen from './SetupScreen';
import { ExamLoadingView } from './exam/ExamStatusViews';
import { choose, menuValue } from '../src/test/selectMenu';

describe('SetupScreen', () => {
  it('starts with nothing selected and shows the OR divider', () => {
    render(<SetupScreen onComplete={() => {}} />);
    expect(menuValue(/Study Language/i)).toBe('');
    expect(screen.getByRole('combobox', { name: /Study Language/i })).toHaveTextContent('Select Language');
    expect(screen.getByRole('combobox', { name: /Current Class/i })).toHaveTextContent('Select Standard / Class');
    expect(screen.getByRole('combobox', { name: /Target Examination/i })).toHaveTextContent('Select Target Exam');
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
    choose(/Study Language/i, 'Hindi');
    choose(/Current Class/i, 'Graduation');
    choose(/Target Examination/i, 'SSC CGL');
    fireEvent.click(screen.getByRole('button', { name: /Create Exam Paper/i }));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ language: 'Hindi', className: 'Graduation', examType: 'SSC CGL' }));
  });

  it.each([
    ['picked from the list', () => { choose(/Study Language/i, 'Hindi'); choose(/Current Class/i, 'Graduation'); choose(/Target Examination/i, 'SSC CGL'); }],
    ['a listed name typed in the box', () => fireEvent.change(screen.getByLabelText(/Exam not in the list/i), { target: { value: 'SSC CGL' } })],
    ['a listed name without subjects typed in the box', () => fireEvent.change(screen.getByLabelText(/Exam not in the list/i), { target: { value: 'NID DAT' } })],
    ['an unlisted name typed in the box', () => fireEvent.change(screen.getByLabelText(/Exam not in the list/i), { target: { value: 'Tokyo Physics' } })],
  ])('reopens as the same exam after a restart, so its saved papers are found: %s', (_name, fill) => {
    const onComplete = vi.fn();
    const first = render(<SetupScreen onComplete={onComplete} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: /Create Exam Paper/i }));
    const saved = onComplete.mock.calls[0][0];
    first.unmount();
    render(<SetupScreen onComplete={onComplete} initialValues={saved} />);
    fireEvent.click(screen.getByRole('button', { name: /Create Exam Paper/i }));
    const id = (p: any) => [p.language, p.className, p.examType, p.subject, p.state];
    expect(id(onComplete.mock.calls[1][0])).toEqual(id(saved));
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
