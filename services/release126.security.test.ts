/** 1.0.26: AI keys are encrypted and kept out of copies; documents are read with limits. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { initKeyVault, readKeysRaw, saveKeysRaw, setKeyVaultForTests } from './storage/keyVault';
import { AI_KEYS_KEY, SCHEMA_KEY } from './storage/keys';
import { runMigrations } from './storage/schema';
import { mirrorNow, setDurableStoreForTests } from './storage/durable';
import { listBackups, resetLocalHistoryForTests, saveBackup } from './localHistory';
import { FileTooBigError, MAX_UNZIPPED_BYTES, readOffice } from './officeText';
import { officeText } from './fileReader';
import { loadMistakes, replaceMistakes, resetStudyStoreForTests } from './study/store';

const KEYS = '{"openrouter":"sk-or-secret"}';
const fakeVault = (opts: { broken?: boolean; lossy?: boolean } = {}) => {
  const data = new Map<string, string>();
  return {
    data,
    get: async ({ key }: { key: string }) => { if (opts.broken) throw new Error('KeyStoreException'); return { value: opts.lossy ? 'garbage' : data.get(key) ?? null }; },
    set: async ({ key, value }: { key: string; value: string }) => { if (opts.broken) throw new Error('KeyStoreException'); data.set(key, value); },
  };
};
const tick = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => { localStorage.clear(); setKeyVaultForTests(null); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { setKeyVaultForTests(null); setDurableStoreForTests(null); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('AI keys', () => {
  it('move into the encrypted store on update and leave plain storage', async () => {
    const v = fakeVault();
    setKeyVaultForTests(v);
    localStorage.setItem(AI_KEYS_KEY, KEYS);
    await initKeyVault();
    expect(readKeysRaw()).toBe(KEYS);
    expect(localStorage.getItem(AI_KEYS_KEY)).toBeNull();
    // The next start reads them from the store.
    setKeyVaultForTests(v);
    expect(readKeysRaw()).toBeNull();
    await initKeyVault();
    expect(readKeysRaw()).toBe(KEYS);
  });

  it.each([['fails', { broken: true }], ['returns something else', { lossy: true }]])('stay where they are when the phone\'s store %s', async (_n, opts) => {
    setKeyVaultForTests(fakeVault(opts));
    localStorage.setItem(AI_KEYS_KEY, KEYS);
    await initKeyVault();
    expect(readKeysRaw()).toBe(KEYS);
    expect(localStorage.getItem(AI_KEYS_KEY)).toBe(KEYS);
  });

  it('newly saved keys work at once and end up encrypted; the web keeps localStorage', async () => {
    const v = fakeVault();
    setKeyVaultForTests(v);
    saveKeysRaw(KEYS);
    expect(readKeysRaw()).toBe(KEYS);
    await tick(); await tick();
    expect(localStorage.getItem(AI_KEYS_KEY)).toBeNull();
    expect(readKeysRaw()).toBe(KEYS);
    expect(v.data.get(AI_KEYS_KEY)).toBe(KEYS);
    setKeyVaultForTests(null);
    saveKeysRaw(KEYS);
    expect(localStorage.getItem(AI_KEYS_KEY)).toBe(KEYS);
  });

  it('are removed from older backups and from the durable copy, which keep everything else', async () => {
    resetLocalHistoryForTests();
    localStorage.setItem(AI_KEYS_KEY, KEYS);
    localStorage.setItem('eq_courses_v1', '{"c":1}');
    localStorage.setItem(SCHEMA_KEY, '2');
    await saveBackup('before-v2-1', { from: 1, localStorage: { [AI_KEYS_KEY]: KEYS, eq_courses_v1: '{"c":0}' } });
    expect((await runMigrations()).to).toBe(3);
    const backups = JSON.stringify(await listBackups());
    expect(backups).not.toContain('sk-or-secret');
    expect(backups).toContain('{\\"c\\":0}');
    expect(localStorage.getItem(AI_KEYS_KEY)).toBe(KEYS); // the keys in use are untouched

    const files = new Map([[`ls:${AI_KEYS_KEY}`, KEYS]]);
    setDurableStoreForTests({
      putMany: async (o: any) => { Object.entries(o.entries).forEach(([k, x]) => files.set(k, x as string)); return { written: 1 }; },
      removeMany: async (o: any) => { o.keys.forEach((k: string) => files.delete(k)); return { removed: 1 }; },
      getMany: async () => ({ entries: {} }), keys: async () => ({ keys: [] }), info: async () => ({ count: 0, bytes: 0 }),
    } as any);
    await mirrorNow();
    expect([...files.keys()]).toContain('ls:eq_courses_v1');
    expect([...files.values()].join()).not.toContain('sk-or-secret');
  });
});

describe('attached documents', () => {
  const docx = (text: string) => zipSync({ 'word/document.xml': strToU8(`<w:p><w:t>${text}</w:t></w:p>`) });

  it('a small file that unpacks to too much is refused', async () => {
    const bomb = zipSync({ 'word/document.xml': new Uint8Array(MAX_UNZIPPED_BYTES + 1) });
    expect(bomb.length).toBeLessThan(200 * 1024);
    await expect(readOffice('docx', bomb)).rejects.toBeInstanceOf(FileTooBigError);
    expect(await readOffice('docx', docx('Syllabus'))).toBe('Syllabus');
  });

  it('a reader that never finishes is stopped', async () => {
    const terminate = vi.fn();
    vi.stubGlobal('Worker', class { terminate = terminate; postMessage() {} });
    await expect(officeText('docx', new Blob([docx('x')]), undefined, 20)).rejects.toThrow('took too long');
    expect(terminate).toHaveBeenCalledOnce();
    const ctl = new AbortController();
    const p = officeText('docx', new Blob([docx('x')]), ctl.signal, 5000).catch(e => e.name);
    await tick(); ctl.abort();
    expect(await p).toBe('AbortError');
    expect(terminate).toHaveBeenCalledTimes(2);
  });

  it('is read in place when the worker cannot start', async () => {
    vi.stubGlobal('Worker', class { onerror: any; terminate() {} postMessage() { setTimeout(() => this.onerror({}), 0); } });
    expect(await officeText('docx', new Blob([docx('Syllabus')]))).toBe('Syllabus');
  });
});

describe('study data', () => {
  it('is parsed once per change, and callers cannot alter the kept copy', () => {
    resetStudyStoreForTests();
    replaceMistakes({ a: { id: 'a', status: 'learning', updatedAt: Date.now(), lastMissedAt: 1 } as any });
    loadMistakes();
    const parse = vi.spyOn(JSON, 'parse');
    const mine = loadMistakes();
    delete mine.a;
    expect(Object.keys(loadMistakes())).toEqual(['a']);
    expect(parse).not.toHaveBeenCalled();
    localStorage.setItem('eq_mistakes_v1', '{}'); // changed elsewhere (a restore)
    expect(loadMistakes()).toEqual({});
  });
});
