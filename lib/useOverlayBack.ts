import { useEffect, useRef } from 'react';
import { pushBackHandler } from '../services/backStack';

/**
 * While `open`, the back button / back gesture calls `close` (and closes nothing else).
 * `nativeOnly`: in the Android app only, with no entry in the browser's history.
 */
export function useOverlayBack(open: boolean, close: () => void, nativeOnly = false): void {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => (open ? pushBackHandler(() => ref.current(), nativeOnly) : undefined), [open, nativeOnly]);
}
