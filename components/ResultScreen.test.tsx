
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ResultScreen from './ResultScreen';

// Mock PretextText
vi.mock('./ui/PretextText', () => ({
  PretextText: ({ text }: { text: string }) => <span>{text}</span>
}));

// Mock firebase
vi.mock('../firebase', () => ({
  getPercentile: vi.fn().mockResolvedValue(95.5)
}));

describe('ResultScreen', () => {
  it('should render score and accuracy correctly', () => {
    render(
      <ResultScreen 
        score={8} 
        total={10} 
        onRestart={vi.fn()} 
        onGoHome={vi.fn()} 
        onReview={vi.fn()} 
      />
    );

    expect(screen.getByText('8/10')).toBeInTheDocument();
    expect(screen.getAllByText('80%').length).toBeGreaterThan(0);
  });

  it('should show correct message based on percentage', () => {
    render(
      <ResultScreen 
        score={10} 
        total={10} 
        onRestart={vi.fn()} 
        onGoHome={vi.fn()} 
        onReview={vi.fn()} 
      />
    );

    expect(screen.getByText("Perfect Score! You're a Wizard!")).toBeInTheDocument();
  });

  it('should call onRestart when "Try Again" is clicked', () => {
    const onRestart = vi.fn();
    render(
      <ResultScreen 
        score={8} 
        total={10} 
        onRestart={onRestart} 
        onGoHome={vi.fn()} 
        onReview={vi.fn()} 
      />
    );

    fireEvent.click(screen.getByText('Try Again'));
    expect(onRestart).toHaveBeenCalled();
  });

  it('should call onReview when "Review Questions" is clicked', () => {
    const onReview = vi.fn();
    render(
      <ResultScreen 
        score={8} 
        total={10} 
        onRestart={vi.fn()} 
        onGoHome={vi.fn()} 
        onReview={onReview} 
      />
    );

    fireEvent.click(screen.getByText('Review Questions'));
    expect(onReview).toHaveBeenCalled();
  });

  it('should call onGoHome when "Back to Dashboard" is clicked', () => {
    const onGoHome = vi.fn();
    render(
      <ResultScreen 
        score={8} 
        total={10} 
        onRestart={vi.fn()} 
        onGoHome={onGoHome} 
        onReview={vi.fn()} 
      />
    );

    fireEvent.click(screen.getByText('Back to Dashboard'));
    expect(onGoHome).toHaveBeenCalled();
  });
});
