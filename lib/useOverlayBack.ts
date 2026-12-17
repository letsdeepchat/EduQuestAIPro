import { useEffect, useRef } from 'react';
import { pushBackHandler } from '../services/backStack';

/** While `open`, the back button / back gesture calls `close` (and closes nothing else). */
export function useOverlayBack(open: boolean, close: () => void): void {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => (open ? pushBackHandler(() => ref.current()) : undefined), [open]);
}
