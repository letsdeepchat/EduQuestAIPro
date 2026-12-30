/** 1.3.0: alarms move on to the next topic, five sets are kept ready, and the backup holds syllabuses and papers. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question, SyllabusData, TopicProgress, UserPreferences } from '../types';

const h = vi.hoisted(() => ({ calls: [] as string[], fail: null as Error | null, allowed: true, count: 10 }));
vi.mock('./aiService', () => ({
  backgroundAllowed: () => h.allowed,
  refreshFreeAllowance: async () => {},
  generateQuestions: async (topic: { name: string }, _p: unknown, count: number) => {
    h.calls.push(topic.name);
    if (h.fail) throw h.fail;
    return Array.from({ length: Math.min(count, h.count) }, (_, i) => ({ id: `g${i}`, text: `${topic.name} ${h.calls.length}-${i}`, options: ['a', 'b', 'c', 'd'], correctAnswer: 0, explanation: '', difficulty: 'Easy' }));
  },
}));

import { keepPapersReady, pickSession, preparePapers, readySets, RETRY_BASE_MS } from './paperPrep';
import { cachedPaperIds, getPaper, onCachedPaperChange, papersOfTopic, practicePapers, resetPaperCacheForTests, savePaper, type CachedPaper } from './paperCache';
import { openTopics, recordTopicResult, slotQueue, syllabusProgress, upgradeProgress } from './study/progression';
import type { StudySlot } from './study/timetable';
import { getDirty, resetStudyStoreForTests } from './study/store';
import { cacheSyllabus, getCachedSyllabus, syllabusBackups } from './syllabus';
import { loadCustomContext, saveCustomContext } from './customContext';
import { resetLocalHistoryForTests } from './localHistory';
import { LAST_PREFS_KEY, SyncEngine, noteCachedPaper, readBackedUpPaper } from './sync/syncEngine';
import type { CloudUser, LibraryCommit, LibraryIndex, RemoteState, SyncBackend } from './sync/types';

const NAMES = ['Workplace Foundation', 'Email Etiquette', 'Status Update and Reporting', 'Agile Ceremony Fluency', 'Stakeholder Calls', 'Negotiation', 'Presentations'];
const prefs = { language: 'English', className: 'Professional', examType: 'Workplace English' } as UserPreferences;
const syllabus = {
  title: 'Workplace English', examInfo: '', duration: '60 minutes', totalQuestions: '20',
  sections: [
    { name: 'Basics', icon: '', description: '', topics: NAMES.slice(0, 2).map((name, i) => ({ id: `s1-t${i + 1}`, name, description: '', section: 'Basics' })) },
    { name: 'Meetings', icon: '', description: '', topics: NAMES.slice(2).map((name, i) => ({ id: `s2-t${i + 1}`, name, description: '', section: 'Meetings' })) },
  ],
} as SyllabusData;
const done = (name: string, masteryLevel = 90, lastPracticed = 1): TopicProgress => ({ topicId: 'x', topicName: name, examType: prefs.examType, masteryLevel, lastPracticed, attempts: 1 });
const slot = (extra: Partial<StudySlot> = {}): StudySlot => ({ id: 'a', topic: NAMES[0], topicId: 's1-t1', section: 'Basics', mode: 'practice', time: '18:00', repeat: { kind: 'daily' }, durationMinutes: 15, enabled: true, createdAt: 1, updatedAt: 1, ...extra });
const names = (q: { name: string }[]) => q.map(t => t.name);
const input = (progress: TopicProgress[] = [], slots: StudySlot[] = []) => ({ prefs, syllabus, slots, progress, weak: [], signal: new AbortController().signal, gapMs: 0 });

const wipe = () => {
  (globalThis as any).indexedDB = new IDBFactory();
  localStorage.clear();
  resetStudyStoreForTests();
  resetLocalHistoryForTests();
  resetPaperCacheForTests();
};
beforeEach(() => { vi.useRealTimers(); wipe(); Object.assign(h, { calls: [], fail: null, allowed: true, count: 10 }); });

describe('the next topic', () => {
  const two = [done(NAMES[0]), done(NAMES[1])];

  it('an alarm for a completed topic opens the first one that is not completed, then the one after it', () => {
    expect(names(slotQueue(slot(), syllabus, two, prefs.examType))[0]).toBe('Status Update and Reporting');
    const three = recordTopicResult(two, syllabus.sections[1].topics[0], prefs.examType, 85);
    expect(names(slotQueue(slot(), syllabus, three, prefs.examType))[0]).toBe('Agile Ceremony Fluency');
  });

  it('"Next topic" and section alarms follow the syllabus order; a chosen topic is kept until completed', () => {
    expect(names(slotQueue(slot({ auto: true }), syllabus, two, prefs.examType))[0]).toBe(NAMES[2]);
    const section = { topic: 'Meetings', section: 'Meetings', topicId: undefined };
    expect(names(slotQueue(slot(section), syllabus, [], prefs.examType))[0]).toBe(NAMES[2]);
    expect(names(slotQueue(slot({ ...section, topic: 'Basics', section: 'Basics' }), syllabus, two, prefs.examType))[0]).toBe(NAMES[2]);
    expect(names(slotQueue(slot({ topic: NAMES[5], topicId: 's2-t4' }), syllabus, two, prefs.examType))[0]).toBe(NAMES[5]);
  });

  it('completed topics come back only when all are completed, the longest unpractised first', () => {
    const all = NAMES.map((n, i) => done(n, 90, 100 - i));
    expect(names(slotQueue(slot(), syllabus, all, prefs.examType))).toEqual([...NAMES].reverse());
  });

  it("another exam's topic with the same id does not count, and a new syllabus keeps completed topics", () => {
    const other = recordTopicResult([], { id: 's1-t1', name: 'Percentages' }, 'SSC CGL', 95);
    expect(openTopics(syllabus, other, prefs.examType)).toHaveLength(NAMES.length);
    const renumbered = { ...syllabus, sections: [{ ...syllabus.sections[0], topics: [{ id: 's1-t1', name: 'New topic', description: '', section: 'Basics' }, { id: 's1-t9', name: NAMES[0], description: '', section: 'Basics' }] }] };
    expect(names(openTopics(renumbered, two, prefs.examType))).toEqual(['New topic']);
    expect(syllabusProgress(renumbered, two, prefs.examType).map(p => p.topicId)).toEqual(['s1-t9']);
  });

  it('older records get their names from the attempts, once', () => {
    const old = [{ topicId: 's1-t1', masteryLevel: 90, lastPracticed: 5, attempts: 3 }, { topicId: 'lost', masteryLevel: 10, lastPracticed: 1, attempts: 1 }];
    const attempt = { id: '1', timestamp: 5, topicId: 's1-t1', topicName: NAMES[0], examType: prefs.examType, score: 9, total: 10, percentage: 90 };
    const up = upgradeProgress(old, [attempt]);
    expect(up).toEqual([{ ...old[0], topicName: NAMES[0], examType: prefs.examType }, old[1]]);
    expect(upgradeProgress(up, [attempt])).toEqual(up);
    const both = upgradeProgress(old, [attempt, { ...attempt, id: '2', topicName: 'Percentages', examType: 'SSC CGL', percentage: 40 }]);
    expect(both.filter(p => p.topicId === 's1-t1').map(p => [p.examType, p.masteryLevel])).toEqual([[prefs.examType, 90], ['SSC CGL', 40]]);
  });
});

describe('five sets ready', () => {
  const two = [done(NAMES[0]), done(NAMES[1])];

  it('are written for the next five open topics, and one that is opened is replaced', async () => {
    await preparePapers(input(two));
    expect(h.calls.slice(0, 5)).toEqual(NAMES.slice(2));
    expect(await readySets(prefs, syllabus, two)).toBe(5);
    const { topic, paper } = await pickSession(prefs, slotQueue(slot(), syllabus, two, prefs.examType), two);
    expect(topic.name).toBe(NAMES[2]);
    expect(paper).toMatchObject({ complete: true, prepared: true });
    // Taken and passed: the next alarm moves on; the buffer is filled again.
    await savePaper({ ...paper!, prepared: undefined, attempts: 1 });
    const three = recordTopicResult(two, topic, prefs.examType, 90);
    expect(await readySets(prefs, syllabus, three)).toBe(4);
    await preparePapers(input(three));
    expect(await readySets(prefs, syllabus, three)).toBe(5);
    expect((await pickSession(prefs, slotQueue(slot(), syllabus, three, prefs.examType), three)).topic.name).toBe(NAMES[3]);
  });

  it('a half-done paper of the next topic is resumed; without any paper one has to be written', async () => {
    const queue = slotQueue(slot({ auto: true }), syllabus, two, prefs.examType);
    expect(await pickSession(prefs, queue, two)).toMatchObject({ topic: { name: NAMES[2] }, paper: null });
    await preparePapers(input(two));
    const own = papersOfTopic(await practicePapers(prefs), { name: NAMES[2] }).ready[0];
    await savePaper({ ...own, prepared: undefined, progress: { answers: { a: 1 } } as any });
    expect((await pickSession(prefs, queue, two)).paper?.id).toBe(own.id);
  });

  it('a set the AI cut short still opens with no connection', async () => {
    h.count = 4;
    await preparePapers(input(two)); // 4 questions, then 4 more
    const p = papersOfTopic(await practicePapers(prefs), { name: NAMES[2] }).ready[0];
    expect(p.questions).toHaveLength(8);
    expect(p).toMatchObject({ complete: true, sections: [{ planned: 8 }], durationSeconds: 720 });
  });

  it('out of quota nothing is asked, and the next try waits longer each time; back online it runs at once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.spyOn(Math, 'random').mockReturnValue(0);
    h.allowed = false;
    const passes: string[] = [];
    const keeper = keepPapersReady(() => ({ prefs, syllabus, slots: [], progress: [], weak: [], gapMs: 0 }), r => passes.push(r));
    const settle = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)); };
    keeper.kick();
    await settle(1500);
    expect(passes).toEqual(['paused']);
    expect(h.calls).toHaveLength(0);
    await settle(RETRY_BASE_MS);
    expect(passes).toHaveLength(2);
    await settle(RETRY_BASE_MS);
    expect(passes).toHaveLength(2); // now two minutes apart
    window.dispatchEvent(new Event('online'));
    await settle(2000);
    expect(passes).toHaveLength(3);
    keeper.stop();
    await settle(3_600_000);
    expect(passes).toHaveLength(3);
    vi.restoreAllMocks();
  });
});

/** An in-memory cloud for one or more accounts. */
function cloud() {
  const lib = { index: null as LibraryIndex | null, sets: {} as Record<string, any>, syl: {} as Record<string, any> };
  const docs = { state: null as RemoteState | null };
  const opts = { deny: false, refuse: '' };
  let uid = 'u1';
  let cb: ((u: CloudUser | null) => void) | null = null;
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const login = async () => { const u = { uid, email: 'a@b.c' }; setTimeout(() => cb?.(u)); return u; };
  const backend: SyncBackend = {
    name: 'fake', onUser(f) { cb = f; f(null); return () => { cb = null; }; },
    signUp: login, signIn: login, signInWithGoogle: login, resumeGoogle: async () => null,
    updateDisplayName: async () => {}, resetPassword: async () => {}, signOut: async () => { cb?.(null); },
    pullState: async () => (uid === 'u1' && docs.state ? copy(docs.state) : null),
    pullBuckets: async () => ({}), pullPapers: async () => [],
    commit: async (_u, p) => { if (p.state && uid === 'u1') docs.state = copy(p.state); },
    pullLibrary: async () => { if (opts.deny) throw { code: 'permission-denied' }; return uid === 'u1' && lib.index ? copy(lib.index) : null; },
    pullSets: async (_u, ids) => ids.map(id => lib.sets[id]).filter(Boolean).map(copy),
    pullSyllabuses: async (_u, ids) => ids.map(id => lib.syl[id]).filter(Boolean).map(copy),
    commitLibrary: async (_u, c: LibraryCommit) => {
      if (opts.deny) throw { code: 'permission-denied' };
      if (c.sets.some(s => s.id === opts.refuse)) throw { code: 'invalid-argument' };
      lib.index = lib.index || { schema: 1, sets: {}, syllabuses: {} };
      c.sets.forEach(s => { lib.sets[s.id] = copy(s); lib.index!.sets[s.id] = { t: s.updatedAt, ready: !!s.prepared }; });
      c.syllabuses.forEach(s => { lib.syl[s.id] = copy(s); lib.index!.syllabuses[s.id] = { t: s.at }; });
      c.removedSets.forEach(id => { delete lib.sets[id]; delete lib.index!.sets[id]; });
    },
  };
  return { backend, lib, docs, opts, as: (u: string) => { uid = u; } };
}
const settle = async (e: SyncEngine) => { for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 0)); await (e as any).running; } };
const q = (id: string): Question => ({ id, text: id, options: ['a', 'b', 'c', 'd'], correctAnswer: 1, explanation: 'why', difficulty: 'Easy' });
const mock = (id: string, extra: Partial<CachedPaper> = {}): CachedPaper => ({ id, key: 'workplace english|professional|english|||mock|', title: 'Mock', mode: 'mock', sections: [{ name: '', planned: 1 }], durationSeconds: 60, questions: [q('1')], complete: true, createdAt: 1, updatedAt: 1, attempts: 0, ...extra });

describe('backup of syllabuses and papers', () => {
  const two = [done(NAMES[0]), done(NAMES[1])];
  const start = async (c: ReturnType<typeof cloud>, onRestore: (x?: any) => void = () => {}) => {
    const e = new SyncEngine(c.backend);
    e.start(onRestore);
    await e.signIn('a@b.c', 'secret1');
    await settle(e);
    return e;
  };
  const fill = async () => {
    localStorage.setItem(LAST_PREFS_KEY, JSON.stringify(prefs));
    localStorage.setItem('topic_progress', JSON.stringify(two));
    cacheSyllabus(prefs, syllabus);
    await preparePapers(input(two));
    await savePaper(mock('attempted', { attempts: 2 }));
    await savePaper(mock('half', { progress: { answers: { 1: 2 } } as any }));
  };

  it('a sign-in on an empty phone brings back the syllabus, completed topics, papers and ready sets with no AI request', async () => {
    await fill();
    const c = cloud();
    const first = await start(c);
    await first.push(true); await settle(first);
    expect(getDirty()).toEqual([]);
    first.stop();
    const asked = h.calls.length;

    wipe();
    const changes: any[] = [];
    const e = await start(c, x => changes.push(x));
    expect(e.getStatus().restored).toMatchObject({ sets: 7, syllabuses: 1 });
    expect(changes.some(x => x?.syllabuses === 1)).toBe(true);
    const back = getCachedSyllabus(prefs)!.data;
    expect(names(back.sections.flatMap(s => s.topics))).toEqual(NAMES);
    const progress = JSON.parse(localStorage.getItem('topic_progress')!);
    expect(names(openTopics(back, progress, prefs.examType))[0]).toBe(NAMES[2]);
    expect(await readySets(prefs, back, progress)).toBe(5);
    expect(await getPaper('attempted')).toMatchObject({ attempts: 2 });
    expect((await getPaper('half'))!.progress).toEqual({ answers: { 1: 2 } });
    expect(h.calls).toHaveLength(asked);
    // Nothing is sent back for what just came down.
    expect(getDirty().filter(k => /^[cxy]:/.test(k))).toEqual([]);
    e.stop();
  });

  it('more papers than one commit holds all go up; a removed one leaves the cloud, not one the store merely lost', async () => {
    for (let i = 0; i < 23; i++) await savePaper(mock(`m${i}`, { updatedAt: i + 1 }));
    const c = cloud();
    const e = await start(c);
    for (let i = 0; i < 4; i++) { await e.push(true); await settle(e); }
    expect(Object.keys(c.lib.sets)).toHaveLength(23);
    const off = onCachedPaperChange(noteCachedPaper);
    const { deletePaper } = await import('./paperCache');
    await deletePaper('m3');
    off();
    await e.push(true); await settle(e);
    expect(c.lib.index!.sets.m3).toBeUndefined();
    (globalThis as any).indexedDB = new IDBFactory();
    resetPaperCacheForTests();
    await e.pull(); await settle(e);
    expect(await cachedPaperIds()).toHaveLength(22);
    e.stop();
  });

  it('a syllabus made from attached files comes back with their text', async () => {
    saveCustomContext(prefs.examType, 'my notes');
    cacheSyllabus({ ...prefs, customContext: 'my notes' }, syllabus);
    expect(syllabusBackups()[0].context).toBe('my notes');
    const c = cloud();
    const e = await start(c); await e.push(true); await settle(e); e.stop();
    wipe();
    (await start(c)).stop();
    expect(loadCustomContext(prefs.examType)).toBe('my notes');
    expect(getCachedSyllabus({ ...prefs, customContext: 'my notes' })).not.toBeNull();
  });

  it('a backup from before 1.3.0, or a damaged paper, restores without an error', async () => {
    const c = cloud();
    c.docs.state = { schema: 1, updatedAt: 1, deviceId: 'd', prefs, topicProgress: [{ topicId: 's1-t1', masteryLevel: 90, lastPracticed: 1, attempts: 1 }] } as any;
    const old = await start(c);
    expect(old.getStatus().phase).toBe('idle');
    expect(JSON.parse(localStorage.getItem('topic_progress')!)).toHaveLength(1);
    old.stop();
    wipe();
    c.lib.index = { schema: 9, sets: { bad: { t: 5 }, ok: { t: 5 } }, syllabuses: { s: { t: 5 } }, future: 1 } as any;
    c.lib.sets = { bad: { id: 'bad', questions: 'no' }, ok: { id: 'ok', key: 'k', questions: [q('1')], shiny: true } };
    c.lib.syl = { s: { id: 's', key: 'x|', at: 5, data: { sections: 'no' } } };
    const e = await start(c);
    expect(e.getStatus()).toMatchObject({ phase: 'idle' });
    expect(await getPaper('ok')).toMatchObject({ mode: 'practice', complete: true, attempts: 0 });
    // Written by a newer version: read, never rewritten.
    await savePaper(mock('mine')); noteCachedPaper({ id: 'mine', kind: 'saved' });
    await e.push(true); await settle(e);
    expect(c.lib.sets.mine).toBeUndefined();
    e.stop();
    expect(readBackedUpPaper(null)).toBeNull();
  });

  it('one refused paper does not hold back the rest, and a refused library leaves the old backup working', async () => {
    await savePaper(mock('big')); await savePaper(mock('fine'));
    const c = cloud();
    c.opts.refuse = 'big';
    const e = await start(c); await e.push(true); await settle(e);
    expect(Object.keys(c.lib.sets)).toEqual(['fine']);
    expect(getDirty()).toEqual([]);
    e.stop();

    wipe();
    await savePaper(mock('p'));
    const d = cloud();
    d.opts.deny = true;
    const f = await start(d); await f.push(true); await settle(f);
    expect(d.docs.state).not.toBeNull();
    expect(f.getStatus()).toMatchObject({ phase: 'idle', pending: 0 });
    expect(f.getStatus().libraryError).toBeTruthy();
    f.stop();
  });

  it("another account on the same phone never receives the last student's papers", async () => {
    await savePaper(mock('sent'));
    cacheSyllabus(prefs, syllabus);
    const c = cloud();
    const e = await start(c); await e.push(true); await settle(e);
    await e.signOut();
    await savePaper(mock('unsent')); noteCachedPaper({ id: 'unsent', kind: 'saved' });
    c.as('u2');
    await e.signIn('b@b.c', 'secret1'); await settle(e);
    await e.push(true); await settle(e);
    expect(await cachedPaperIds()).toEqual(['unsent']); // kept: it is not in any backup
    expect(c.lib.sets.unsent).toBeUndefined();
    expect(getDirty().filter(k => /^[cy]:/.test(k))).toEqual([]);
    e.stop();
  });

  it('offline nothing is sent or reported; it goes when the phone is back online', async () => {
    const c = cloud();
    const e = await start(c); await e.push(true); await settle(e);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await savePaper(mock('later')); noteCachedPaper({ id: 'later', kind: 'saved' });
    await e.push(true); await settle(e);
    expect(c.lib.sets.later).toBeUndefined();
    expect(e.getStatus().phase).toBe('idle');
    online.mockRestore();
    await e.push(true); await settle(e);
    expect(c.lib.sets.later).toBeTruthy();
    e.stop();
  });
});
