import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import React from 'react';
import { WelcomeScreen, isOnboarded, markOnboarded, ONBOARDED_KEY } from './WelcomeScreen';
import { BottomNav } from './BottomNav';
import { clampRing, pickCustomTone, loadCustomTone, ALARM_TONES } from '../services/study/alarms';
import { DEFAULT_SETTINGS } from '../services/study/store';

beforeEach(() => localStorage.clear());

describe('1.0.16 welcome screen', () => {
  it('offers Play as Guest and remembers the choice', () => {
    const onGuest = vi.fn();
    render(<WelcomeScreen engine={null} status={null} onGuest={onGuest} />);
    expect(isOnboarded()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Play as Guest' }));
    expect(onGuest).toHaveBeenCalled();
    markOnboarded('guest');
    expect(localStorage.getItem(ONBOARDED_KEY)).toBe('guest');
    expect(isOnboarded()).toBe(true);
  });
});

describe('1.0.16 bottom navigation', () => {
  it('has the five main places and marks the current one', () => {
    const onSelect = vi.fn();
    render(<BottomNav active="timetable" onSelect={onSelect} badges={{ plan: 3 }} />);
    for (const name of ['Home', 'Study Plan', 'Timetable', 'History', 'Settings']) expect(screen.getByRole('button', { name: new RegExp(name) })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Timetable/ })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: /History/ }));
    expect(onSelect).toHaveBeenCalledWith('history');
  });
});

describe('1.0.16 alarm sound', () => {
  it('rings 15 seconds by default, clamped to 10 to 15', () => {
    expect(DEFAULT_SETTINGS.ringSeconds).toBe(15);
    expect(clampRing(NaN)).toBe(15);
    expect(clampRing(3)).toBe(10);
    expect(clampRing(60)).toBe(15);
    expect(clampRing(12)).toBe(12);
    expect(ALARM_TONES).toHaveLength(5);
  });

  it('keeps a picked audio file in the browser and refuses non-audio files', async () => {
    await expect(pickCustomTone(new File(['x'], 'notes.txt', { type: 'text/plain' }))).rejects.toThrow(/not an audio file/);
    const tone = await pickCustomTone(new File(['RIFF'], 'bell.wav', { type: 'audio/wav' }));
    expect(tone.name).toBe('bell.wav');
    expect(loadCustomTone()?.dataUrl).toMatch(/^data:audio\/wav/);
  });
});
