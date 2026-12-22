/**
 * Start-up of the storage layer.
 *
 * Before the first screen: only when the durable copy's index is missing
 * (first start of 1.0.20, or WebView data was lost) is the copy listed and
 * anything missing put back. The AI keys are read from the encrypted store.
 *
 * After the first screen, when idle: ask the browser to keep storage
 * persistent, run data migrations, then keep the durable copy current.
 */
import { restoreIfNeeded, startDurableMirror, type RestoreResult } from './durable';
import { initKeyVault } from './keyVault';
import { runMigrations } from './schema';
import { whenIdle } from '../../lib/lazyView';

export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    const s = navigator.storage;
    if (!s?.persist) return null;
    if (await s.persisted?.()) return true;
    return await s.persist();
  } catch {
    return null;
  }
}

/** Waits at most `ms` for the restore, so a stuck bridge never blocks start. */
export async function beforeFirstRender(ms = 4000): Promise<RestoreResult | null> {
  try {
    return await Promise.race([
      Promise.all([restoreIfNeeded(), initKeyVault()]).then(([restored]) => restored),
      new Promise<null>(resolve => setTimeout(() => resolve(null), ms)),
    ]);
  } catch {
    return null;
  }
}

export function afterFirstRender(): void {
  whenIdle(() => {
    requestPersistentStorage().catch(() => {});
    runMigrations()
      .catch(() => null)
      .finally(() => startDurableMirror(whenIdle));
  }, 3000);
}
