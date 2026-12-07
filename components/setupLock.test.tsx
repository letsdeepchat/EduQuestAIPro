import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import Layout from './Layout';
import SetupScreen from './SetupScreen';

describe('BrowserStack 1.0.12 fixes: setup screens', () => {
  const layout = (showNav?: boolean) => render(
    <Layout onGoHome={() => {}} onOpenHistory={() => {}} hasReviewData={false} user={null}
      onSignIn={async () => {}} onSignOut={async () => {}} showNav={showNav}>
      <p>body</p>
    </Layout>);

  it('hides Dashboard, Exam History and Current Review during first-run AI Core setup', () => {
    layout(false);
    expect(screen.queryByRole('button', { name: 'Dashboard' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Exam History/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Current Review' })).toBeNull();
  });

  it('shows the navigation once setup is done', () => {
    layout();
    expect(screen.getByRole('button', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exam History/ })).toBeInTheDocument();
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
