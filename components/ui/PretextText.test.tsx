
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PretextText } from './PretextText';

import { prepare } from 'pretext';

// Mock pretext
vi.mock('pretext', () => ({
  prepare: vi.fn((config) => ({
    height: 20,
    width: config.width || 100,
    lines: []
  }))
}));

describe('PretextText', () => {
  it('should render text correctly', () => {
    render(<PretextText text="Hello World" />);
    expect(screen.getByText('Hello World')).toBeInTheDocument();
  });

  it('should use the specified component tag', () => {
    const { container } = render(<PretextText text="Heading" as="h1" />);
    expect(container.querySelector('h1')).toBeInTheDocument();
    expect(screen.getByText('Heading')).toBeInTheDocument();
  });

  it('should apply custom className', () => {
    render(<PretextText text="Styled Text" className="custom-class" />);
    expect(screen.getByText('Styled Text')).toHaveClass('custom-class');
  });

  it('should apply height from layout if width is provided', () => {
    render(<PretextText text="Fixed Width" width={500} />);
    const element = screen.getByText('Fixed Width');
    expect(element.style.height).toBe('20px');
  });

  it('should fallback to standard rendering if pretext fails', () => {
    vi.mocked(prepare).mockImplementationOnce(() => {
      throw new Error('Pretext failed');
    });

    render(<PretextText text="Fallback Text" />);
    expect(screen.getByText('Fallback Text')).toBeInTheDocument();
  });
});
