/**
 * What only the last student may use on a shared phone: their AI keys (and
 * the model set-up saved with them), the text of the files they attached,
 * and their Lens session. None of it is in the cloud copy, so it can't be
 * brought back. Called only when a different account signs in: never for the
 * same account, a first sign-in, a sign-out or an app update.
 */
import { AI_CONFIG_KEY, CORE_UNVERIFIED_KEY, CUSTOM_CONTEXT_KEY, LENS_LAST_KEY } from '../storage/keys';
import { clearKeys } from '../storage/keyVault';
import { rewriteBackups } from '../localHistory';
import { dropSyllabusesFromFiles } from '../syllabus';

export async function clearLastStudent(): Promise<void> {
  // Works at once; the encrypted copy is overwritten in the background.
  void clearKeys();
  [AI_CONFIG_KEY, CORE_UNVERIFIED_KEY, CUSTOM_CONTEXT_KEY, LENS_LAST_KEY].forEach(k => { try { localStorage.removeItem(k); } catch { /* blocked */ } });
  dropSyllabusesFromFiles();
  try {
    // Also stops a session that is still being solved (it would save itself again).
    const { closeLensSession } = await import('../lensSession');
    closeLensSession();
  } catch { /* Lens was never opened: the saved copy is already gone */ }
  // Snapshots made before a data migration hold the files' text and the Lens session too.
  await rewriteBackups(data => {
    const ls = (data as { localStorage?: Record<string, string> } | null)?.localStorage;
    if (!ls || !(CUSTOM_CONTEXT_KEY in ls || LENS_LAST_KEY in ls)) return null;
    const { [CUSTOM_CONTEXT_KEY]: _files, [LENS_LAST_KEY]: _lens, ...rest } = ls;
    return { ...(data as object), localStorage: rest };
  }).catch(() => {});
}
