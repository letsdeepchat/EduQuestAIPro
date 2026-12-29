/**
 * Back button / back gesture for overlays (the camera, sheets). An overlay
 * registers a handler while it is open; the newest one gets the back action
 * first, before the screen underneath, so back closes only the overlay (the
 * same as its Cancel button) and never leaves the app.
 *
 * In the Android app the native back handler asks here first. In a browser
 * an overlay also adds a history entry, so the browser's back button and
 * gesture close it the same way.
 */
import { isNativeApp } from '../lib/native';

type Handler = () => void;
const stack: { fn: Handler; id: number }[] = [];
let nextId = 1;

/** Closes the newest overlay. False when none is open. */
export function handleOverlayBack(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.fn();
  return true;
}

export const overlayCount = () => stack.length;

/**
 * Registers an overlay's close handler. With nativeOnly the browser history is
 * left alone (menus and dialogs opened many times on one screen). Returns the
 * release function (call it when the overlay closes).
 */
export function pushBackHandler(fn: Handler, nativeOnly = false): () => void {
  const id = nextId++;
  stack.push({ fn, id });
  let onPop: ((e: PopStateEvent) => void) | null = null;
  const web = !nativeOnly && typeof window !== 'undefined' && !isNativeApp() && typeof history !== 'undefined';
  if (web) {
    try {
      history.pushState({ ...(history.state || {}), eqOverlay: id }, '');
      onPop = () => {
        // Only the newest overlay answers the browser's back.
        if (stack[stack.length - 1]?.id !== id) return;
        if (onPop) window.removeEventListener('popstate', onPop);
        onPop = null;
        fn();
      };
      window.addEventListener('popstate', onPop);
    } catch { /* history unavailable */ }
  }
  return () => {
    const i = stack.findIndex(h => h.id === id);
    if (i >= 0) stack.splice(i, 1);
    if (onPop) {
      window.removeEventListener('popstate', onPop);
      onPop = null;
      // Closed by its own button: the entry it added stays (going back over it
      // does nothing), since stepping back here could close the next overlay.
    }
  };
}

/** For tests. */
export const resetBackStackForTests = () => { stack.length = 0; };
