
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QuestionCard } from './QuestionCard';
import { Question } from '../../types';

// Mock PretextText
vi.mock('../ui/PretextText', () => ({
  PretextText: ({ text }: { text: string }) => <span>{text}</span>
}));

const mockQuestion: Question = {
  id: 'q1',
  text: 'What is 2 + 2?',
  options: ['3', '4', '5', '6'],
  correctAnswer: 1,
  explanation: '2 + 2 = 4',
  difficulty: 'Easy',
  section: 'Math'
};

describe('QuestionCard', () => {
  it('should render question text and options', () => {
    render(
      <QuestionCard 
        question={mockQuestion} 
        userAnswer={null} 
        onAnswerSelect={vi.fn()} 
        showExplanation={false} 
        isMock={false} 
      />
    );

    expect(screen.getByText('What is 2 + 2?')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
  });

  it('should call onAnswerSelect when an option is clicked', () => {
    const onAnswerSelect = vi.fn();
    render(
      <QuestionCard 
        question={mockQuestion} 
        userAnswer={null} 
        onAnswerSelect={onAnswerSelect} 
        showExplanation={false} 
        isMock={false} 
      />
    );

    fireEvent.click(screen.getByText('4'));
    expect(onAnswerSelect).toHaveBeenCalledWith(1);
  });

  it('should show explanation when showExplanation is true', () => {
    render(
      <QuestionCard 
        question={mockQuestion} 
        userAnswer={1} 
        onAnswerSelect={vi.fn()} 
        showExplanation={true} 
        isMock={false} 
      />
    );

    expect(screen.getByText('2 + 2 = 4')).toBeInTheDocument();
  });

  it('should disable buttons if userAnswer is not null and not isMock', () => {
    render(
      <QuestionCard 
        question={mockQuestion} 
        userAnswer={1} 
        onAnswerSelect={vi.fn()} 
        showExplanation={false} 
        isMock={false} 
      />
    );

    const buttons = screen.getAllByRole('button');
    buttons.forEach(button => {
      if (button.textContent?.includes('Report Error')) return;
      expect(button).toBeDisabled();
    });
  });

  it('should NOT disable buttons if isMock is true even if userAnswer is not null', () => {
    render(
      <QuestionCard 
        question={mockQuestion} 
        userAnswer={1} 
        onAnswerSelect={vi.fn()} 
        showExplanation={false} 
        isMock={true} 
      />
    );

    const buttons = screen.getAllByRole('button');
    buttons.forEach(button => {
      if (button.textContent?.includes('Report Error')) return;
      expect(button).not.toBeDisabled();
    });
  });
});
