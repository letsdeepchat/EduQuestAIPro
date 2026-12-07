/**
 * Light / dark / system theme. The choice lives in the study settings (so it
 * is backed up with the profile); "system" follows the phone. In the Android
 * app the WebView always reports a light scheme (the shell's theme is light),
 * so the shell's Theme plugin reports the phone's night mode and recolours
 * the status and navigation bars.
 */
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './native';
import { loadSettings, subscribeStudy } from '../services/study/store';

interface ThemePlugin {
  set(o: { dark: boolean }): Promise<void>;
  getSystem(): Promise<{ dark: boolean }>;
}
const NativeTheme = registerPlugin<ThemePlugin>('Theme');
const CACHE = 'eq_theme_dark';

const hasNativeTheme = () => {
  try {
    return isNativeApp() && !!((window as any).Capacitor?.PluginHeaders as { name: string }[] | undefined)?.some(h => h.name === 'Theme');
  } catch {
    return false;
  }
};

let systemDark = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;

export function resolveDark(pref = loadSettings().theme): boolean {
  return pref === 'dark' || (pref === 'system' && systemDark);
}

export function applyTheme(dark = resolveDark()): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#191817' : '#FAF9F6');
  try { localStorage.setItem(CACHE, dark ? '1' : '0'); } catch { /* storage blocked */ }
  if (hasNativeTheme()) NativeTheme.set({ dark }).catch(() => {});
}

let started = false;

/** Applies the saved theme at once (no flash) and keeps it current. */
export function initTheme(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  try { if (localStorage.getItem(CACHE) === '1') document.documentElement.classList.add('dark'); } catch { /* */ }
  applyTheme();
  subscribeStudy(() => applyTheme());
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', e => {
    if (hasNativeTheme()) return;
    systemDark = e.matches;
    applyTheme();
  });
  if (hasNativeTheme()) {
    NativeTheme.getSystem().then(r => { systemDark = !!r.dark; applyTheme(); }).catch(() => {});
    window.addEventListener('eq-system-theme', (e: Event) => {
      systemDark = !!(e as CustomEvent).detail?.dark;
      applyTheme();
    });
  }
}
