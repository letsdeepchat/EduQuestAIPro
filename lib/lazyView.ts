import React from 'react';

/**
 * A screen loaded on demand, with `preload()` to fetch it ahead of time.
 * The app's start-up code then holds only the first screen; the others are
 * preloaded once the first screen is drawn and the phone is idle, so moving
 * to them is still instant.
 */
export type PreloadableComponent<P> = React.LazyExoticComponent<React.ComponentType<P>> & { preload: () => Promise<unknown> };

export function lazyView<P>(load: () => Promise<{ default: React.ComponentType<P> }>): PreloadableComponent<P> {
  let pending: Promise<{ default: React.ComponentType<P> }> | null = null;
  const once = () => {
    if (!pending) {
      pending = load();
      pending.catch(() => { pending = null; });
    }
    return pending;
  };
  const C = React.lazy(once) as PreloadableComponent<P>;
  C.preload = once;
  return C;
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
