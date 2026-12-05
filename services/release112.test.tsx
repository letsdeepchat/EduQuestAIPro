import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { AnswerRecorder, micErrorMessage, openMicrophone } from './voiceRecorder';
import { InterviewVoice } from './voiceEngine';
import { foregroundBusy, inForeground, resetForegroundForTests } from './foreground';
import { startQuestionStream } from './questionStream';
import { holdScreenOn, wakeLockHolders } from '../lib/wakeLock';
import { ExamTimerHeader, langCode } from '../components/exam/ExamTimerHeader';
import { ConfirmSheet } from '../components/exam/ConfirmSheet';
import type { Question } from '../types';

const named = (name: string) => Object.assign(new Error(name), { name });
const tick = () => new Promise(r => setTimeout(r, 0));
const deferred = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };
const q = (text: string): Question => ({ id: text, text, options: ['a', 'b', 'c', 'd'], correctAnswer: 0, explanation: '', difficulty: 'Medium' } as Question);

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); resetForegroundForTests(); });

describe('microphone start (Android WebView)', () => {
  it('asks for plain { audio: true } first', async () => {
    const stream = {} as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    expect(await openMicrophone({ getUserMedia } as any)).toBe(stream);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
  });

  it('retries once with the raw microphone when the device says it is busy', async () => {
    const stream = {} as MediaStream;
    const getUserMedia = vi.fn().mockRejectedValueOnce(named('NotReadableError')).mockResolvedValueOnce(stream);
    expect(await openMicrophone({ getUserMedia } as any)).toBe(stream);
    expect(getUserMedia.mock.calls[1][0]).toEqual({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  });

  it('does not retry a refused permission', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(named('NotAllowedError'));
    await expect(openMicrophone({ getUserMedia } as any)).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('explains each failure in words a student can act on', () => {
    expect(micErrorMessage(named('NotAllowedError'))).toMatch(/Allow the microphone/);
    expect(micErrorMessage(named('NotReadableError'))).toMatch(/busy or could not start/);
    expect(micErrorMessage(named('NotFoundError'))).toMatch(/No microphone/);
    expect(micErrorMessage(new Error('boom'))).toBe('Could not start recording: boom');
  });

  it('stops the device voice before opening the microphone', async () => {
    const order: string[] = [];
    Object.defineProperty(window, 'speechSynthesis', { value: { cancel: () => order.push('cancel'), getVoices: () => [] }, configurable: true });
    const track = { stop: vi.fn() };
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia: vi.fn(async (c: unknown) => { order.push(`mic ${JSON.stringify(c)}`); return { getTracks: () => [track] }; }) } });
    class FakeRecorder { state = 'inactive'; mimeType = 'audio/webm'; ondataavailable: any; onstop: any; static isTypeSupported = () => true; start() { this.state = 'recording'; } stop() { this.state = 'inactive'; this.onstop?.(); } }
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    const rec = new AnswerRecorder();
    await rec.start();
    expect(order).toEqual(['cancel', 'mic {"audio":true}']);
    expect(rec.recording).toBe(true);
    rec.cancel();
    expect(track.stop).toHaveBeenCalled();
  });
});

describe('interviewer audio is released before recording', () => {
  it('closes the AudioContext and cancels speech; the next speak makes a fresh one', async () => {
    const made: any[] = [];
    class FakeCtx { state = 'running'; close = vi.fn(async () => { this.state = 'closed'; }); resume = vi.fn(async () => {}); suspend = vi.fn(async () => {}); constructor() { made.push(this); } }
    vi.stubGlobal('AudioContext', FakeCtx);
    const cancel = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', { value: { cancel, getVoices: () => [], speak: (u: any) => setTimeout(() => u.onend?.(), 0), addEventListener: () => {} }, configurable: true });
    (window as any).SpeechSynthesisUtterance = function (this: any, t: string) { this.text = t; };
    const voice = new InterviewVoice({ lang: 'en-IN', geminiKey: () => undefined, preference: () => 'device', onState: () => {} });
    voice.unlock();
    expect(made).toHaveLength(1);
    await voice.releaseAudio();
    expect(made[0].close).toHaveBeenCalled();
    expect(cancel).toHaveBeenCalled();
    voice.unlock();
    expect(made).toHaveLength(2);
  });
});

describe('translation goes before background question writing', () => {
  it('starts no new background batch while a translation runs, then resumes', async () => {
    const started: string[] = [];
    const calls: { job: string; d: ReturnType<typeof deferred<Question[]>> }[] = [];
    const stream = startQuestionStream({
      jobs: [{ section: 'A', count: 1, starter: true }, { section: 'A', count: 1 }, { section: 'A', count: 1 }, { section: 'A', count: 1 }],
      concurrency: 1, starterConcurrency: 1, idPrefix: 't', backoffMs: [],
      generate: (job) => { const d = deferred<Question[]>(); started.push(job.starter ? 'starter' : 'bg'); calls.push({ job: job.section, d }); return d.promise; },
    }, { onQuestions: () => {}, onFatal: () => {} });
    expect(started).toEqual(['starter']);
    calls[0].d.resolve([q('one')]);
    await tick();
    expect(started).toEqual(['starter', 'bg']);

    // The student switches language: the translation runs as foreground work.
    const translation = deferred<void>();
    const done = inForeground(() => translation.promise);
    expect(foregroundBusy()).toBe(true);
    calls[1].d.resolve([q('two')]);
    await tick();
    expect(started).toEqual(['starter', 'bg']); // held

    translation.resolve();
    await done;
    await tick();
    expect(foregroundBusy()).toBe(false);
    expect(started).toEqual(['starter', 'bg', 'bg']); // resumed
    stream.cancel();
  });
});

describe('screen wake lock', () => {
  let released: number;
  let requests: number;
  beforeEach(() => {
    released = 0; requests = 0;
    const wakeLock = { request: vi.fn(async () => { requests++; const s = { released: false, release: async () => { s.released = true; released++; } }; return s; }) };
    Object.defineProperty(navigator, 'wakeLock', { value: wakeLock, configurable: true });
  });
  afterEach(() => { delete (navigator as any).wakeLock; });

  it('holds the screen on, asks again after the page comes back, and lets go with the last holder', async () => {
    const a = holdScreenOn();
    const b = holdScreenOn();
    await tick();
    expect(requests).toBe(1);
    expect(wakeLockHolders()).toBe(2);
    a();
    a(); // releasing twice is harmless
    expect(released).toBe(0);
    b();
    await tick();
    expect(released).toBe(1);
    expect(wakeLockHolders()).toBe(0);

    const c = holdScreenOn();
    await tick();
    expect(requests).toBe(2);
    // The browser drops the lock while hidden; on return it is asked for again.
    await (navigator as any).wakeLock.request.mock.results[1].value.then((s: any) => s.release());
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await tick();
    expect(requests).toBe(3);
    c();
  });
});

describe('test header language switcher and centred dialogs', () => {
  it('shows a compact language chip in the exam header', () => {
    const onLanguage = vi.fn();
    render(<ExamTimerHeader title="SSC CGL Mock" index={0} total={100} deadline={Date.now() + 60000} onTimeUp={() => {}} onExit={() => {}} onOpenPalette={() => {}} progress={0} language="Hindi" onLanguage={onLanguage} />);
    const chip = screen.getByRole('combobox', { name: 'Question language' });
    expect(chip).toHaveTextContent('HI');
    fireEvent.click(chip);
    fireEvent.click(screen.getByRole('option', { name: 'Tamil' }));
    expect(onLanguage).toHaveBeenCalledWith('Tamil');
    expect(langCode('English')).toBe('EN');
    expect(langCode('Klingon')).toBe('KL');
  });

  it('centres the confirmation dialog on phones too', () => {
    render(<ConfirmSheet open title="Leave this exam?" confirmLabel="Leave" onConfirm={() => {}} onCancel={() => {}} />);
    const overlay = screen.getByRole('alertdialog', { name: 'Leave this exam?' });
    expect(overlay.className).toContain('items-center');
    expect(overlay.className).not.toContain('items-end');
  });
});
