/** 1.2.0 (built first as 1.0.28): fixes from the full app walk (back button on popups, interview end, page top, readable errors). */
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const chat = vi.hoisted(() => vi.fn());
vi.mock('../services/aiService', async orig => ({ ...(await orig<any>()), chatComplete: chat, getBestKey: () => ({ key: 'k', provider: 'openrouter' }) }));

import { formatError } from '../services/aiService';
import { handleOverlayBack, overlayCount } from '../services/backStack';
import { ConfirmSheet } from './exam/ConfirmSheet';
import InterviewSession from './InterviewSession';
import { RecorderPanel } from './interview/RecorderPanel';
import Layout from './Layout';
import { SocialShareModal } from './SocialShareModal';
import { SelectMenu } from './ui/SelectMenu';

const back = () => { let used = false; act(() => { used = handleOverlayBack(); }); return used; };
beforeEach(() => {
  chat.mockReset();
  localStorage.clear();
  Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], addEventListener() {}, speak: (u: any) => setTimeout(() => u.onend?.(), 1), cancel() {} }, configurable: true });
  (window as any).SpeechSynthesisUtterance = function (this: any, t: string) { this.text = t; };
});

describe('Android back closes the popup on top, not the screen', () => {
  it('closes an open list and leaves the browser history alone', () => {
    const entries = history.length;
    render(<SelectMenu label="Exam" value="" options={[{ value: 'a', label: 'A' }]} onChange={vi.fn()} placeholder="Select" />);
    expect(back()).toBe(false);
    fireEvent.click(screen.getByRole('combobox', { name: 'Exam' }));
    expect(overlayCount()).toBe(1);
    expect(back()).toBe(true);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(overlayCount()).toBe(0);
    expect(history.length).toBe(entries);
  });

  it('cancels a yes/no dialog and releases it when it unmounts', () => {
    const onCancel = vi.fn(), onConfirm = vi.fn();
    const { rerender, unmount } = render(<ConfirmSheet open={false} title="T" confirmLabel="Yes" onCancel={onCancel} onConfirm={onConfirm} />);
    expect(overlayCount()).toBe(0);
    rerender(<ConfirmSheet open title="T" confirmLabel="Yes" onCancel={onCancel} onConfirm={onConfirm} />);
    expect(back()).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    unmount();
    expect(overlayCount()).toBe(0);
  });
});

it('opens each screen at its top, and keeps the place on the same screen', () => {
  const page = (screenKey: string) => <Layout onGoHome={() => {}} screenKey={screenKey}><p>x</p></Layout>;
  const { container, rerender } = render(page('home'));
  const main = container.querySelector('main')!;
  main.scrollTop = 500;
  rerender(page('home'));
  expect(main.scrollTop).toBe(500);
  rerender(page('study'));
  expect(main.scrollTop).toBe(0);
});

it('names the share dialog close button', () => {
  const props: any = { isOpen: true, onClose: vi.fn(), data: { percentage: 50, score: 1, total: 2, examType: 'SSC CGL' } };
  render(<SocialShareModal {...props} />);
  const closers = screen.getAllByRole('button', { name: 'Close' });
  expect(closers).toHaveLength(2); // the X at the top and the button at the bottom
  fireEvent.click(closers[0]);
  expect(props.onClose).toHaveBeenCalled();
});

it('explains an unreadable AI reply in plain words', () => {
  for (const m of ['No JSON found in AI response', 'Unexpected end of JSON input']) {
    expect(formatError(new Error(m))).toMatch(/couldn't read\. Tap Retry/);
  }
});

it('ends the interview: no more answering, "Finish" is not an answer, and a new one can start', async () => {
  const turn = (o: object) => JSON.stringify({ feedback: null, remark: '', topic: '', guidance: '', closing: false, ...o });
  chat
    .mockResolvedValueOnce(turn({ question: 'Introduce yourself.' }))
    .mockResolvedValueOnce(turn({ question: 'Why this job?', feedback: { score: 70, summary: 'Good.', strengths: [], improve: [] } }))
    .mockResolvedValueOnce(turn({ question: 'Thank you.', closing: true }))
    .mockResolvedValueOnce(turn({ question: 'Welcome again.' }));
  const onBack = vi.fn();
  render(<InterviewSession prefs={{ examType: 'UPSC CSE (IAS/IPS)', language: 'English', className: 'Graduation', apiKeys: [] } as any} onBack={onBack} />);
  fireEvent.click(screen.getByRole('button', { name: /Begin interview/ }));
  await screen.findByText('Introduce yourself.');
  fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'I am an engineer.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send response' }));
  await screen.findByText('Why this job?');
  fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'half an ans' } });
  fireEvent.click(screen.getByRole('button', { name: /finish/i }));
  expect(await screen.findByText(/Interview finished · average 70\/100 over 1 answer$/)).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'New interview' }));
  expect(await screen.findByText('Welcome again.')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('');
  expect(chat.mock.calls[3][2]).toHaveLength(1); // a fresh talk: none of the old turns are sent
});

it('starts the recording clock at 0:00 however long the panel was waiting', () => {
  const props = { getLevel: () => 0, onDiscard: vi.fn() };
  const { rerender } = render(<RecorderPanel {...props} state="idle" startedAt={0} />);
  rerender(<RecorderPanel {...props} state="recording" startedAt={Date.now() + 177_000} />);
  expect(screen.getByText('0:00')).toBeInTheDocument();
});
