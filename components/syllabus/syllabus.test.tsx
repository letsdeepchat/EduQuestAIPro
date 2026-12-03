import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ResearchSyllabusView } from './ResearchSyllabusView';
import { normalizeSyllabus } from '../../services/syllabus';
import type { UserPreferences } from '../../types';

const prefs: UserPreferences = { language: 'English', className: 'Graduate', examType: 'SSC CGL' };
const syllabus = normalizeSyllabus({
  title: 'SSC CGL 2026 Syllabus', examInfo: 'Tier 1 is a computer based test.', totalQuestions: '100', totalMarks: '200', duration: '60 minutes',
  negativeMarking: '0.5 per wrong answer', examPattern: '4 sections of 25 questions', cutoff: 'UR 150', rankAnalysis: 'Top 1% above 170',
  sections: [
    { name: 'Quantitative Aptitude', icon: '📊', questionCount: 25, topics: [{ id: 'q1', name: 'Percentages', description: 'Profit and loss' }] },
    { name: 'General Awareness', icon: '🌍', questionCount: 25, topics: [{ id: 'g1', name: 'History' }] },
  ],
  sources: [{ title: 'SSC notice', uri: 'https://ssc.gov.in' }],
});

describe('ResearchSyllabusView', () => {
  it('shows the full layout with placeholders while research runs', () => {
    render(<ResearchSyllabusView syllabus={null} prefs={prefs} />);
    expect(screen.getByText('SSC CGL · Graduate')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Researching the official syllabus/);
    expect(screen.getByRole('button', { name: /Start Mock Test/ })).toBeDisabled();
    expect(screen.getByText('Exam pattern')).toBeInTheDocument();
    expect(screen.getByText('Sections and chapters')).toBeInTheDocument();
  });

  it('fills the same cards from the syllabus data, with no debug details', () => {
    const onStartPractice = vi.fn();
    const onStartMock = vi.fn();
    render(<ResearchSyllabusView syllabus={syllabus} prefs={prefs} onStartPractice={onStartPractice} onStartMock={onStartMock} />);
    expect(screen.getByText('SSC CGL 2026 Syllabus')).toBeInTheDocument();
    expect(screen.getByText('60 minutes')).toBeInTheDocument();
    expect(screen.getByText('Questions per section')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Start Mock Test/ }));
    expect(onStartMock).toHaveBeenCalled();
    // First section is open; its chapter can be practised directly.
    fireEvent.click(screen.getByRole('button', { name: 'Practice Percentages' }));
    expect(onStartPractice).toHaveBeenCalledWith(expect.objectContaining({ id: 'q1', section: 'Quantitative Aptitude' }));
    // Other sections open on tap.
    expect(screen.queryByText('History')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /General Awareness/ }));
    expect(screen.getByText('History')).toBeInTheDocument();
    expect(screen.queryByText(/Real-Time Verified|Syncing|grounding|api key|gemini/i)).not.toBeInTheDocument();
  });
});
