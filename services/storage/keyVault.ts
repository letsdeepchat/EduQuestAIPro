/**
 * The student's AI keys. In the Android app they are kept encrypted by the
 * phone's Keystore (android-lite SecureStore.java), not as plain text in
 * WebView storage, and are left out of the durable copy and of the backups
 * made before a data migration. On the web, where there is no such store,
 * they stay in localStorage as before.
 *
 * Screens read the keys synchronously, so they are loaded into memory before
 * the first screen is drawn. The plain copy written by older versions is
 * removed only after the encrypted one has been read back and matches; if the
 * phone's Keystore doesn't work, nothing changes.
 */
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from '../../lib/native';
import { safeGetItem, safeRemoveItem, safeSetItem } from '../storageService';
import { AI_KEYS_KEY } from './keys';

interface SecureStorePlugin {
  get(o: { key: string }): Promise<{ value: string | null }>;
  set(o: { key: string; value: string }): Promise<void>;
}

const Secure = registerPlugin<SecureStorePlugin>('SecureStore');
let override: SecureStorePlugin | null = null;
const vault = (): SecureStorePlugin | null => {
  if (override) return override;
  if (!isNativeApp()) return null;
  try {
    const headers = (window as any).Capacitor?.PluginHeaders as { name: string }[] | undefined;
    return headers?.some(h => h.name === 'SecureStore') ? Secure : null;
  } catch { return null; }
};

/** The keys as JSON, once the encrypted store is in use; undefined while they live in localStorage. */
let loaded: string | null | undefined;

/** Encrypts `raw` and checks it can be read back. */
async function store(v: SecureStorePlugin, raw: string): Promise<boolean> {
  await v.set({ key: AI_KEYS_KEY, value: raw });
  return (await v.get({ key: AI_KEYS_KEY })).value === raw;
}

/** Loads the keys, moving a plain copy into the encrypted store first. Never throws. */
export async function initKeyVault(): Promise<void> {
  const v = vault();
  if (!v) return;
  try {
    const plain = safeGetItem(AI_KEYS_KEY);
    if (plain !== null) {
      if (!(await store(v, plain))) return;
      // The student may have saved new keys meanwhile: those stay for the next start.
      if (safeGetItem(AI_KEYS_KEY) !== plain) return;
      loaded = plain;
      safeRemoveItem(AI_KEYS_KEY);
    } else {
      loaded = (await v.get({ key: AI_KEYS_KEY })).value;
    }
  } catch (err: any) {
    console.warn('Encrypted key storage is not available on this device:', err?.message || err);
  }
}

/** The saved keys as JSON ({"provider": "key"}), or null. */
export const readKeysRaw = (): string | null => safeGetItem(AI_KEYS_KEY) ?? loaded ?? null;

/** Saves the keys. They work at once; the encrypted copy is written in the background. */
export function saveKeysRaw(raw: string): void {
  const v = vault();
  if (!v) { safeSetItem(AI_KEYS_KEY, raw); return; }
  // Plain until the encrypted copy is confirmed, so a crash in between loses nothing.
  safeSetItem(AI_KEYS_KEY, raw);
  store(v, raw).then(ok => {
    if (!ok || safeGetItem(AI_KEYS_KEY) !== raw) return;
    loaded = raw;
    safeRemoveItem(AI_KEYS_KEY);
  }).catch(() => { /* stays in localStorage; the next start tries again */ });
}

const NO_KEYS = '{}';
/**
 * Forgets the keys (a different account signed in). Works at once: an empty
 * list hides the encrypted copy until that has been overwritten too, so
 * neither a crash in between nor a failing Keystore brings the keys back.
 */
export async function clearKeys(): Promise<void> {
  const v = vault();
  safeRemoveItem(AI_KEYS_KEY);
  if (!v) return;
  loaded = NO_KEYS;
  safeSetItem(AI_KEYS_KEY, NO_KEYS);
  try {
    if (!(await store(v, NO_KEYS))) return;
    loaded = NO_KEYS;
    // Unless the new student has saved their own keys meanwhile.
    if (safeGetItem(AI_KEYS_KEY) === NO_KEYS) safeRemoveItem(AI_KEYS_KEY);
  } catch { /* the empty list stays; the next start overwrites the old copy */ }
}

/** For tests: a fake store standing in for the native one (null: none). */
export const setKeyVaultForTests = (v: SecureStorePlugin | null) => { override = v; loaded = undefined; };
