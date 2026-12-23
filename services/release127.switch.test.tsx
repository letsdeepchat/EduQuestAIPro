/** 1.0.27: a different account on the same phone never gets the last student's AI keys, attached files or Lens session. */
import 'fake-indexeddb/auto';
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudUser, SyncBackend } from './sync/types';

const cloud = vi.hoisted(() => ({ login: null as null | ((u: any) => void) }));
vi.mock('./sync/firestoreBackend', () => ({ get firestoreBackend() { return backend(); } }));
vi.mock('./aiService', async orig => ({ ...(await orig<any>()), listOpenRouterModels: async () => [], listGeminiModels: async () => ({ models: [] }) }));

import App from '../App';
import { SyncEngine, setSyncEngineForTests } from './sync/syncEngine';
import { clearKeys, initKeyVault, readKeysRaw, saveKeysRaw, setKeyVaultForTests } from './storage/keyVault';
import { AI_CONFIG_KEY, AI_KEYS_KEY, CUSTOM_CONTEXT_KEY, LENS_LAST_KEY } from './storage/keys';
import { loadCustomContext, saveCustomContext } from './customContext';
import { getLensSession, resetLensForTests } from './lensSession';
import { cacheSyllabus, getCachedSyllabus } from './syllabus';
import { listBackups, resetLocalHistoryForTests, saveBackup } from './localHistory';
import { mirrorNow, setDurableStoreForTests } from './storage/durable';
import { resetStudyStoreForTests } from './study/store';

const as = (uid: string): CloudUser => ({ uid, email: `${uid}@example.com`, displayName: uid });
function backend(): SyncBackend {
  const none = async () => { throw new Error('n/a'); };
  return {
    name: 'fake',
    onUser(cb) { cloud.login = cb; cb(null); return () => { cloud.login = null; }; },
    signUp: none, signIn: none, signInWithGoogle: none, resumeGoogle: async () => null, updateDisplayName: async () => {}, resetPassword: async () => {},
    async signOut() { cloud.login?.(null); },
    pullState: async () => null, pullBuckets: async () => ({}), pullPapers: async () => [], commit: async () => {},
  } as SyncBackend;
}
const KEYS = '{"openrouter":"sk-or-alice"}';
const NOTES = 'Alice notes on photosynthesis';
const PREFS = { examType: 'My College', className: '', language: 'English' } as any;
const SYLLABUS = { title: 'T', examInfo: '', sections: [{ name: 'Bio', icon: 'x', topics: [{ id: 't', name: 'Leaf', description: '' }] }] } as any;
const slowTick = () => new Promise(r => setTimeout(r, 30));

/** What Alice leaves behind. */
const aliceUsesPhone = () => {
  localStorage.setItem(AI_CONFIG_KEY, '{"provider":"openrouter","model":"m"}');
  saveKeysRaw(KEYS);
  saveCustomContext(PREFS.examType, NOTES);
  localStorage.setItem(LENS_LAST_KEY, JSON.stringify({ id: 'l', title: 'Photo', items: [{ n: 1, source: 'Alice question', status: 'done' }], phase: 'done', warnings: [], startedAt: 1 }));
  cacheSyllabus({ ...PREFS, customContext: NOTES }, SYLLABUS);
  cacheSyllabus({ ...PREFS, examType: 'SSC CGL' }, SYLLABUS);
};
const everythingAlice = () => {
  expect(readKeysRaw()).toBe(KEYS);
  expect(localStorage.getItem(AI_CONFIG_KEY)).not.toBeNull();
  expect(loadCustomContext(PREFS.examType)).toBe(NOTES);
  expect(getLensSession()?.items[0].source).toBe('Alice question');
  expect(getCachedSyllabus({ ...PREFS, customContext: NOTES })).not.toBeNull();
};
const nothingAlice = () => {
  expect(readKeysRaw() || '{}').toBe('{}');
  expect(loadCustomContext(PREFS.examType)).toBe('');
  expect(getLensSession()).toBeNull();
  expect(JSON.stringify({ ...localStorage })).not.toMatch(/alice|photosynthesis/i);
};
const login = async (uid: string | null) => { await act(async () => { cloud.login!(uid ? as(uid) : null); await slowTick(); await slowTick(); }); };

const vaultOf = (data = new Map<string, string>(), broken = () => false) => ({
  data,
  get: async ({ key }: { key: string }) => { if (broken()) throw new Error('KeyStoreException'); return { value: data.get(key) ?? null }; },
  set: async ({ key, value }: { key: string; value: string }) => { if (broken()) throw new Error('KeyStoreException'); data.set(key, value); },
});

beforeEach(() => {
  localStorage.clear(); resetStudyStoreForTests(); resetLocalHistoryForTests(); resetLensForTests();
  setKeyVaultForTests(null); setSyncEngineForTests(null);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { setKeyVaultForTests(null); setDurableStoreForTests(null); setSyncEngineForTests(null); vi.restoreAllMocks(); });

describe('account switch', () => {
  const start = () => { const changes: unknown[] = []; new SyncEngine(backend()).start(c => changes.push(c)); return changes; };

  it('clears what the last student left when a different account signs in', async () => {
    const vault = vaultOf();
    setKeyVaultForTests(vault);
    const changes = start();
    await login('alice');
    aliceUsesPhone();
    await slowTick();
    await saveBackup('before-v3-1', { from: 2, localStorage: { [CUSTOM_CONTEXT_KEY]: NOTES, [LENS_LAST_KEY]: 'Alice', eq_courses_v1: '{}' } });
    const files = new Map<string, string>();
    setDurableStoreForTests({
      putMany: async ({ entries }) => { Object.entries(entries).forEach(([k, v]) => files.set(k, v)); return { written: 1 }; },
      getMany: async ({ keys }) => ({ entries: Object.fromEntries(keys.map(k => [k, files.get(k) ?? null])) }),
      keys: async () => ({ keys: [...files.keys()] }), removeMany: async ({ keys }) => { keys.forEach(k => files.delete(k)); return { removed: keys.length }; },
      info: async () => ({ count: files.size, bytes: 0 }),
    });
    await mirrorNow();
    expect([...files.values()].join()).toMatch(/photosynthesis/);

    await login(null);
    everythingAlice(); // signing out alone clears nothing
    await login('bob');
    nothingAlice();
    expect([...vault.data.values()].join()).not.toMatch(/alice/);
    expect(changes).toContainEqual({ switched: true });
    expect(getCachedSyllabus({ ...PREFS, examType: 'SSC CGL' })).not.toBeNull(); // no student's own material in it
    await mirrorNow();
    expect([...files.values()].join()).not.toMatch(/photosynthesis|Alice question/);
    const backup = JSON.stringify((await listBackups())[0].data);
    expect(backup).not.toMatch(/photosynthesis|Alice/);
    expect(backup).toMatch(/eq_courses_v1/);

    // Bob's own key stays from then on.
    saveKeysRaw('{"google":"bob-key"}');
    await slowTick();
    await login(null); await login('bob');
    expect(readKeysRaw()).toBe('{"google":"bob-key"}');
  });

  it('clears nothing for the same account, a restart, an update or a first sign-in after guest use', async () => {
    let changes = start();
    aliceUsesPhone(); // as a guest
    await login('alice');
    everythingAlice();
    await login(null); await login('alice');
    everythingAlice();
    changes = start(); // the app starts again (after an update too)
    await login('alice');
    everythingAlice();
    expect(changes).not.toContainEqual({ switched: true });
  });
});

describe('clearing the encrypted keys', () => {
  it('holds when the Keystore fails or the app closes half-way', async () => {
    let broken = false;
    const vault = vaultOf(new Map(), () => broken);
    setKeyVaultForTests(vault);
    saveKeysRaw(KEYS);
    await slowTick();
    broken = true;
    await clearKeys();
    expect(readKeysRaw()).toBe('{}');
    // Next start, Keystore still failing; then one where it works again.
    setKeyVaultForTests(vault);
    await initKeyVault();
    expect(readKeysRaw()).toBe('{}');
    broken = false;
    setKeyVaultForTests(vault);
    await initKeyVault();
    expect(readKeysRaw()).toBe('{}');
    expect(vault.data.get(AI_KEYS_KEY)).toBe('{}');
  });

  it('wins over a save or a load still under way, and never drops keys saved after it', async () => {
    const vault = vaultOf(new Map([[AI_KEYS_KEY, KEYS]]));
    setKeyVaultForTests(vault);
    const loading = initKeyVault();
    saveKeysRaw(KEYS);
    const clearing = clearKeys();
    expect(readKeysRaw()).toBe('{}');
    await Promise.all([loading, clearing]); await slowTick();
    expect(readKeysRaw()).toBe('{}');
    expect(vault.data.get(AI_KEYS_KEY)).toBe('{}');
    const again = clearKeys();
    saveKeysRaw('{"google":"bob-key"}');
    await again; await slowTick();
    expect(readKeysRaw()).toBe('{"google":"bob-key"}');
    expect(vault.data.get(AI_KEYS_KEY)).toBe('{"google":"bob-key"}');
  });
});

describe('the app', () => {
  it('starts the new student at AI Core with a note, and leaves the same student alone', async () => {
    localStorage.setItem('eq_onboarded_v1', 'account');
    aliceUsesPhone();
    render(<App />);
    await waitFor(() => expect(cloud.login).toBeTruthy());
    await login('alice');
    expect(screen.queryByText(/signed in with a different account/)).toBeNull();
    expect(readKeysRaw()).toBe(KEYS);
    await login(null);
    await login('bob');
    expect(await screen.findByText(/signed in with a different account/)).toBeInTheDocument();
    expect(await screen.findByText('Configure AI Core')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Resume previous session/ })).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/sk-or-alice/);
    nothingAlice();
  });
});
