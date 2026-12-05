import { useEffect } from 'react';
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './native';

/**
 * Keeps the screen on while a mock test or interview is running.
 *
 * - Browsers: the Screen Wake Lock API. The browser drops the lock whenever
 *   the page is hidden, so it is asked for again when the page comes back.
 * - Android app: the WebView has no Wake Lock API, so the app shell sets
 *   FLAG_KEEP_SCREEN_ON on its window (KeepAwake.keepAwake / allowSleep).
 *
 * Several screens may hold it at once; the screen may sleep again only when
 * the last one lets go.
 */

interface KeepAwakePlugin {
  keepAwake(): Promise<void>;
  allowSleep(): Promise<void>;
}
const KeepAwake = registerPlugin<KeepAwakePlugin>('KeepAwake');

type Sentinel = { released: boolean; release: () => Promise<void> };
let holders = 0;
let sentinel: Sentinel | null = null;
let requesting = false;

async function requestWebLock() {
  const wl = (navigator as any)?.wakeLock;
  if (!wl || !holders || requesting || (sentinel && !sentinel.released) || document.visibilityState !== 'visible') return;
  requesting = true;
  try {
    const s: Sentinel = await wl.request('screen');
    if (holders) sentinel = s; else s.release().catch(() => {});
  } catch { /* denied (battery saver, not visible): the test still runs */ } finally {
    requesting = false;
  }
}

const onVisibility = () => { if (document.visibilityState === 'visible') void requestWebLock(); };

/** Starts holding the screen on. Returns the release for this holder. */
export function holdScreenOn(): () => void {
  let held = true;
  if (holders++ === 0) {
    if (isNativeApp()) KeepAwake.keepAwake().catch(() => {});
    document.addEventListener('visibilitychange', onVisibility);
  }
  void requestWebLock();
  return () => {
    if (!held) return;
    held = false;
    if (--holders > 0) return;
    document.removeEventListener('visibilitychange', onVisibility);
    if (isNativeApp()) KeepAwake.allowSleep().catch(() => {});
    sentinel?.release().catch(() => {});
    sentinel = null;
  };
}

/** Keeps the screen on while `active` is true and the component is mounted. */
export function useWakeLock(active: boolean) {
  useEffect(() => (active ? holdScreenOn() : undefined), [active]);
}

export const wakeLockHolders = () => holders;
