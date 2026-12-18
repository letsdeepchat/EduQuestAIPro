import React from 'react';

/**
 * A screen loaded on demand, with `preload()` to fetch it ahead of time.
 * The app's start-up code then holds only the first screen; the others are
 * preloaded once the first screen is drawn and the phone is idle, so moving
 * to them is still instant.
 */
export type PreloadableComponent<P> = React.ComponentType<P> & { preload: () => Promise<unknown> };

export function lazyView<P extends object>(load: () => Promise<{ default: React.ComponentType<P> }>): PreloadableComponent<P> {
  let pending: Promise<{ default: React.ComponentType<P> }> | null = null;
  let Loaded: React.ComponentType<P> | null = null;
  const once = () => {
    if (!pending) {
      pending = load().then(m => { Loaded = m.default; return m; });
      pending.catch(() => { pending = null; });
    }
    return pending;
  };
  const Lazy = React.lazy(once);
  // Once loaded (preloaded at idle), render the screen directly. Going through
  // React.lazy would still suspend on its first render, and React holds a
  // suspended screen back for about 300 ms per step: opening a test took ~0.8 s.
  const View = ((props: P) => (Loaded ? React.createElement(Loaded, props) : React.createElement(Lazy as any, props))) as PreloadableComponent<P>;
  View.preload = once;
  return View;
}

/** Runs work when the main thread is idle (or after `timeout` ms at the latest). */
export function whenIdle(fn: () => void, timeout = 2000): () => void {
  const w = window as any;
  if (typeof w.requestIdleCallback === 'function') {
    const id = w.requestIdleCallback(fn, { timeout });
    return () => w.cancelIdleCallback?.(id);
  }
  const t = setTimeout(fn, Math.min(timeout, 300));
  return () => clearTimeout(t);
}
