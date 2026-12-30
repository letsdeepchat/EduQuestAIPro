import { describe, it, expect, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  getLocalPaper, listLocalPapers, listPaperSummaries, makeLocalPaper, saveLocalPaper, deleteLocalPaper,
  listBackups, resetLocalHistoryForTests, summarize, type LocalExamPaper,
} from './localHistory';
import { findWeakConcepts } from './weakAreas';
import { CURRENT_SCHEMA_VERSION, readSchemaVersion, runMigrations } from './storage/schema';
import { mirrorNow, restoreIfNeeded, setDurableStoreForTests, hashOf } from './storage/durable';
import { DURABLE_INDEX_KEY, SCHEMA_KEY, isDurableKey, isTempKey } from './storage/keys';
import { resetPaperCacheForTests } from './paperCache';

const q = (id: string, concept: string, correct = 1, section = 'Quant') =>
  ({ id, question: `Q ${id}`, options: ['a', 'b', 'c', 'd'], correctAnswer: correct, explanation: 'Because '.repeat(40), concept, section } as any);

const paperOf = (i: number, examType = 'SSC CGL'): LocalExamPaper => makeLocalPaper({
  examType, mode: 'mock', score: 1, total: 3, timestamp: 1_700_000_000_000 + i * 1000,
  questions: [q(`${i}a`, 'Ratio'), q(`${i}b`, 'Percent'), q(`${i}c`, 'Ratio')], userAnswers: [0, 1, null], marked: [`${i}b`],
});

/** Writes papers the way 1.0.19 did: database version 1, one store, no index. */
async function seedV1(papers: LocalExamPaper[]) {
  await new Promise<void>((done, fail) => {
    const req = indexedDB.open('eduquest-local', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('papers', { keyPath: 'id' }).createIndex('timestamp', 'timestamp');
    req.onsuccess = () => {
      const tx = req.result.transaction('papers', 'readwrite');
      papers.forEach(p => tx.objectStore('papers').put(p));
      tx.oncomplete = () => { req.result.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
    req.onerror = () => fail(req.error);
  });
}

/** In-memory stand-in for the Android DurableStore plugin. */
const fakeStore = () => {
  const files = new Map<string, string>();
  const calls = { putMany: 0, written: 0 };
  return {
    files, calls,
    async putMany({ entries }: { entries: Record<string, string> }) { calls.putMany++; Object.entries(entries).forEach(([k, v]) => { files.set(k, v); calls.written++; }); return { written: Object.keys(entries).length }; },
    async getMany({ keys }: { keys: string[] }) { return { entries: Object.fromEntries(keys.map(k => [k, files.get(k) ?? null])) }; },
    async keys({ prefix = '' }: { prefix?: string }) { return { keys: [...files.keys()].filter(k => k.startsWith(prefix)) }; },
    async removeMany({ keys }: { keys: string[] }) { keys.forEach(k => files.delete(k)); return { removed: keys.length }; },
    async info() { return { count: files.size, bytes: [...files.values()].join('').length }; },
  };
};

beforeEach(() => {
  (globalThis as any).indexedDB = new IDBFactory();
  resetLocalHistoryForTests();
  resetPaperCacheForTests();
  setDurableStoreForTests(null);
  localStorage.clear();
});

describe('Light paper index (1.0.20)', () => {
  it('upgrades a 1.0.19 database in place: every paper kept, index built, nothing lost', async () => {
    const old = Array.from({ length: 12 }, (_, i) => paperOf(i));
    await seedV1(old);
    const list = await listPaperSummaries();
    expect(list).toHaveLength(12);
    expect(list[0].id).toBe(old[11].id); // newest first
    expect((list[0] as any).questions).toBeUndefined(); // light: no questions read
    const full = await listLocalPapers();
    expect(full.map(p => p.id).sort()).toEqual(old.map(p => p.id).sort());
    expect(full.find(p => p.id === old[3].id)!.questions).toHaveLength(3);
  });

  it('weak areas from the light index match those from full papers', async () => {
    const papers = Array.from({ length: 6 }, (_, i) => paperOf(i));
    for (const p of papers) await saveLocalPaper(p);
    const now = 1_700_000_100_000;
    const fromFull = findWeakConcepts(papers, { examType: 'SSC CGL', now });
    const fromIndex = findWeakConcepts(await listPaperSummaries(), { examType: 'SSC CGL', now });
    expect(fromIndex).toEqual(fromFull);
    expect(fromIndex.map(w => w.concept)).toContain('Ratio');
  });

  it('a summary is a small fraction of the paper', () => {
    const p = paperOf(1);
    expect(JSON.stringify(summarize(p)).length).toBeLessThan(JSON.stringify(p).length / 2);
  });

  it('opens a full paper by id, from memory the second time', async () => {
    const p = paperOf(7);
    await saveLocalPaper(p);
    resetLocalHistoryForTests();
    const first = await getLocalPaper(p.id);
    expect(first?.questions).toHaveLength(3);
    const second = await getLocalPaper(p.id);
    expect(second).toBe(first); // same object: no database read
    await deleteLocalPaper(p.id);
    expect(await getLocalPaper(p.id)).toBeNull();
    expect(await listPaperSummaries()).toHaveLength(0);
  });
});

describe('Data migrations (1.0.20)', () => {
  it('migrates v1-shaped data forward with a backup first, and is idempotent', async () => {
    // A device on 1.0.19: papers in IndexedDB v1, one in the old localStorage
    // fallback, a Lens session from 1.0.18 without item status, study data.
    const old = [paperOf(1), paperOf(2)];
    await seedV1(old);
    const legacy = paperOf(3);
    localStorage.setItem('edu_quest_papers', JSON.stringify([legacy]));
    localStorage.setItem('eq_lens_last_v1', JSON.stringify({ id: 's1', items: [{ n: 1, source: 'Q1', solution: { steps: ['x'] } }, { n: 2, source: 'Q2' }], phase: 'done' }));
    localStorage.setItem('eq_memory_notes_v1', JSON.stringify({ n1: { id: 'n1', text: 'Note' } }));
    localStorage.setItem('eq_courses_v1', JSON.stringify({ c1: { id: 'c1', examType: 'SSC CGL' } }));
    expect(readSchemaVersion()).toBe(0);

    const report = await runMigrations();
    expect(report.from).toBe(0);
    expect(report.to).toBe(CURRENT_SCHEMA_VERSION);
    expect(report.backup).toBe(true);
    expect(localStorage.getItem(SCHEMA_KEY)).toBe(String(CURRENT_SCHEMA_VERSION));

    const backups = await listBackups();
    expect(backups).toHaveLength(1);
    expect((backups[0].data as any).localStorage['eq_memory_notes_v1']).toContain('Note');

    const ids = (await listPaperSummaries()).map(p => p.id).sort();
    expect(ids).toEqual([old[0].id, old[1].id, legacy.id].sort());
    expect(localStorage.getItem('edu_quest_papers')).toContain(legacy.id); // source left in place
    const lens = JSON.parse(localStorage.getItem('eq_lens_last_v1')!);
    expect(lens.items.map((i: any) => i.status)).toEqual(['done', 'pending']);
    expect(lens.warnings).toEqual([]);
    // Notes and courses untouched.
    expect(JSON.parse(localStorage.getItem('eq_memory_notes_v1')!)).toEqual({ n1: { id: 'n1', text: 'Note' } });

    const again = await runMigrations();
    expect(again.ran).toEqual([]);
    expect(await listBackups()).toHaveLength(1);
  });

  it('a fresh install gets the current version without a backup', async () => {
    const report = await runMigrations();
    expect(report.to).toBe(CURRENT_SCHEMA_VERSION);
    expect(report.backup).toBe(false);
  });
});

describe('Durable on-device copy (1.0.20)', () => {
  it('copies user data (not caches), then only what changed', async () => {
    const store = fakeStore();
    setDurableStoreForTests(store as any);
    localStorage.setItem('eq_memory_notes_v1', '{"a":1}');
    localStorage.setItem('edu_quest_all_keys', '{"google":"k"}');
    localStorage.setItem('edu_quest_translations', '{"big":true}');
    localStorage.setItem('unrelated', 'x');
    await saveLocalPaper(paperOf(1));

    const first = await mirrorNow({ deep: true });
    expect(first.written).toBe(2);
    expect([...store.files.keys()].join()).not.toContain('edu_quest_all_keys'); // secret: never copied (1.0.26)
    expect(store.files.has('ls:eq_memory_notes_v1')).toBe(true);
    expect(store.files.has('ls:edu_quest_translations')).toBe(false);
    expect(store.files.has('ls:unrelated')).toBe(false);
    expect([...store.files.keys()].some(k => k.startsWith('paper:'))).toBe(true);

    expect((await mirrorNow({ deep: true })).written).toBe(0);
    localStorage.setItem('eq_memory_notes_v1', '{"a":2}');
    localStorage.setItem('eq_courses_v1', '{}');
    await mirrorNow();
    localStorage.setItem('eq_memory_notes_v1', '{"a":3}');
    localStorage.removeItem('eq_courses_v1');
    const third = await mirrorNow();
    expect(third).toEqual({ written: 1, removed: 1 });
    expect(store.files.get('ls:eq_memory_notes_v1')).toBe('{"a":3}');
  });

  it('puts back lost WebView data on start, without overwriting what is there', async () => {
    const store = fakeStore();
    setDurableStoreForTests(store as any);
    const p1 = paperOf(1), p2 = paperOf(2);
    localStorage.setItem('eq_memory_notes_v1', '{"saved":true}');
    localStorage.setItem('eq_courses_v1', '{"c":1}');
    await saveLocalPaper(p1);
    await saveLocalPaper(p2);
    await mirrorNow({ deep: true });

    // WebView storage lost (but one key was already written again by the app).
    (globalThis as any).indexedDB = new IDBFactory();
    resetLocalHistoryForTests();
    localStorage.clear();
    localStorage.setItem('eq_courses_v1', '{"c":"new"}');

    const r = await restoreIfNeeded();
    expect(r.keys).toBe(1);
    expect(r.papers).toBe(2);
    expect(localStorage.getItem('eq_memory_notes_v1')).toBe('{"saved":true}');
    expect(localStorage.getItem('eq_courses_v1')).toBe('{"c":"new"}'); // not overwritten
    expect((await listPaperSummaries()).map(p => p.id).sort()).toEqual([p1.id, p2.id].sort());
  });

  it('does nothing before drawing once the copy has been checked', async () => {
    const store = fakeStore();
    setDurableStoreForTests(store as any);
    localStorage.setItem(DURABLE_INDEX_KEY, JSON.stringify({ v: 1, ls: {}, papers: {}, cache: {} }));
    let listed = 0;
    store.keys = async () => { listed++; return { keys: [] }; };
    await restoreIfNeeded();
    expect(listed).toBe(0);
  });

  it('hash changes with the value', () => {
    expect(hashOf('abc')).not.toBe(hashOf('abd'));
    expect(hashOf('abc')).toBe(hashOf('abc'));
  });

  it('caches are temporary, user data is not', () => {
    expect(isTempKey('edu_quest_translations')).toBe(true);
    // 1.3.0: the syllabus holds the completed topics' names, and topic progress was never copied.
    ['edu_quest_syllabus_cache', 'topic_progress', 'eq_memory_notes_v1', 'eq_courses_v1', 'eq_mistakes_v1', 'eq_slots_v1', 'eq_lens_last_v1', 'eq_paper_cache_v1']
      .forEach(k => { expect(isTempKey(k)).toBe(false); expect(isDurableKey(k)).toBe(true); });
  });
});

describe('Upgrade safety guards (1.0.20)', () => {
  const root = resolve(__dirname, '..');
  const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

  it('the Android origin, package and scheme never change', () => {
    const java = read('android-lite/src/com/eduquestai/prep/MainActivity.java');
    expect(java).toContain('private static final String ORIGIN = "https://localhost";');
    // Package name kept from earlier versions, so updates keep the data.
    expect(read('android-lite/AndroidManifest.xml')).toContain('package="com.eduquestai.prep"');
    expect(read('android-lite/build.sh')).toMatch(/APP_ID="\$\{APP_ID:-com\.eduquestai\.prep\}"/);
    expect(read('android-lite/build.sh').match(/--rename-manifest-package "\$APP_ID"/g)).toHaveLength(2);
    expect(read('android-lite/AndroidManifest.xml')).toContain('android:authorities="com.eduquestai.prep.files"');
    expect(java).not.toMatch(/clearCache\s*\(|deleteAllData\s*\(|WebStorage\.getInstance\(\)\.delete/);
  });

  it('no code wipes user storage', () => {
    const files = ['index.tsx', 'App.tsx', 'services/localHistory.ts', 'services/paperCache.ts', 'services/storage/durable.ts', 'services/storage/schema.ts', 'services/storage/tempCache.ts'];
    for (const f of files) {
      const src = read(f);
      expect(src, f).not.toMatch(/localStorage\.clear\(\)|indexedDB\.deleteDatabase|deleteDatabase\(/);
    }
    // The web start-up only removes app-shell caches, by name.
    expect(read('index.tsx')).toMatch(/APP_SHELL_CACHE\.test\(name\)/);
  });

  it('database and key names do not contain the app version', async () => {
    const { APP_VERSION } = await import('../lib/version');
    const names = ['eduquest-local', 'eduquest-papercache', ...['eq_memory_notes_v1', 'eq_courses_v1']];
    names.forEach(n => expect(n).not.toContain(APP_VERSION));
    expect(read('services/localHistory.ts')).not.toMatch(/APP_VERSION/);
  });
});
