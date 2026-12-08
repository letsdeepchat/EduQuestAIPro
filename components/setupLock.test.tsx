import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import Layout from './Layout';
import SetupScreen from './SetupScreen';

describe('BrowserStack 1.0.12 fixes: setup screens', () => {
  const layout = (showNav?: boolean) => render(
    <Layout onGoHome={() => {}} showNav={showNav} headerExtra={<button type="button">Profile</button>}
      bottomNav={<nav aria-label="Main"><button type="button">History</button></nav>}>
      <p>body</p>
    </Layout>);

  it('hides the header buttons and bottom navigation during first-run AI Core setup', () => {
    layout(false);
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Profile' })).toBeNull();
  });

  it('shows the bottom navigation once setup is done', () => {
    layout();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Profile' })).toBeInTheDocument();
  });

  it('shows an amber "Key not verified" badge instead of Live Core when no key was checked', () => {
    const onChangeAI = vi.fn();
    const { rerender } = render(<SetupScreen onComplete={() => {}} onChangeAI={onChangeAI} coreVerified={false} />);
    expect(screen.queryByText('Live Core')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Key not verified/ }));
    expect(onChangeAI).toHaveBeenCalled();
    rerender(<SetupScreen onComplete={() => {}} onChangeAI={onChangeAI} />);
    expect(screen.getByText('Live Core')).toBeInTheDocument();
  });
});
