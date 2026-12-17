/**
 * The system back button / back gesture during a test. The exam screen
 * registers a handler that opens its own Stay / Leave sheet (the same one the
 * top-left Cancel button opens), so the WebView never shows a raw
 * "localhost says" dialog.
 */
type Handler = () => void;
let handler: Handler | null = null;

/** The exam screen claims the back action while it is open. Returns a release function. */
export function onExamBack(fn: Handler): () => void {
  handler = fn;
  return () => { if (handler === fn) handler = null; };
}

/** Called by the app's back handler. False when no exam screen is listening. */
export function requestExamExit(): boolean {
  if (!handler) return false;
  handler();
  return true;
}
