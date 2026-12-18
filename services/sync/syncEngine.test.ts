import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question } from '../../types';
import type { MistakeItem } from '../study/mistakes';
import { logPaperMistakes } from '../study/mistakes';
import { getDirty, markDirty, loadMistakes, loadSlots, loadTasks, resetStudyStoreForTests, saveSlot } from '../study/store';
import { addCustomTask } from '../study/tasks';
import { getGame, recordSession } from '../study/gamification';
import { listLocalPapers, makeLocalPaper, saveLocalPaper, resetLocalHistoryForTests } from '../localHistory';
import type { LocalExamPaper } from '../localHistory';
import { BUDGET, LAST_PREFS_KEY, SyncEngine, friendlyError, mergeTopicProgress } from './syncEngine';
import type { CloudUser, CommitPayload, RemoteState, SyncBackend } from './types';

/** An in-memory cloud with read/write counters, standing in for Firestore. */
function fakeCloud() {
  const docs: { state: RemoteState | null; buckets: Record<number, MistakeItem[]>; papers: Record<string, LocalExamPaper> } = { state: null, buckets: {}, papers: {} };
  const counts = { reads: 0, writes: 0, commits: 0 };
  let userCb: ((u: CloudUser | null) => void) | null = null;
  const user: CloudUser = { uid: 'u1', email: 'student@example.com', displayName: 'Asha' };
  const backend: SyncBackend = {
    name: 'fake',
    onUser(cb) { userCb = cb; cb(null); return () => { userCb = null; }; },
    async signUp() { setTimeout(() => userCb?.(user)); return user; },
    async signIn() { setTimeout(() => userCb?.(user)); return user; },
    async signInWithGoogle() { setTimeout(() => userCb?.(user)); return user; },
    async resumeGoogle() { return null; },
    async updateDisplayName() {},
    async resetPassword() {},
    async signOut() { userCb?.(null); },
    async pullState() { counts.reads++; return docs.state ? JSON.parse(JSON.stringify(docs.state)) : null; },
    async pullBuckets(_u, buckets) { counts.reads += buckets.length; return Object.fromEntries(buckets.map(b => [b, docs.buckets[b] || []])); },
    async pullPapers(_u, ids) { counts.reads += ids.length; return ids.map(id => docs.papers[id]).filter(Boolean); },
    async commit(_u, p: CommitPayload) {
      counts.commits++;
      if (p.state) { docs.state = JSON.parse(JSON.stringify(p.state)); counts.writes++; }
      Object.entries(p.buckets || {}).forEach(([b, items]) => { docs.buckets[+b] = JSON.parse(JSON.stringify(items)); counts.writes++; });
      (p.papers || []).forEach(x => { docs.papers[x.id] = JSON.parse(JSON.stringify(x)); counts.writes++; });
    },
  };
  return { backend, docs, counts };
}

const q = (id: string): Question => ({ id, text: `Q${id}`, options: ['a', 'b', 'c', 'd'], correctAnswer: 2, explanation: '', difficulty: 'Easy', concept: 'Percentages', section: 'Quant' });

const wipeDevice = () => {
  localStorage.clear();
  resetStudyStoreForTests();
  resetLocalHistoryForTests();
};

const settle = async (engine: SyncEngine) => {
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 0));
    await (engine as any).running;
  }
};

beforeEach(() => { wipeDevice(); vi.useRealTimers(); });

describe('sync engine', () => {
  it('uploads the device on sign-up and restores everything after storage is cleared', async () => {
    // Study on the device before having an account.
    const paper = makeLocalPaper({ examType: 'SSC CGL', mode: 'mock', score: 1, total: 3, questions: [q('1'), q('2'), q('3')], userAnswers: [2, 0, 1] });
    await saveLocalPaper(paper);
    logPaperMistakes(paper);
    saveSlot({ id: 'slot-a', topic: 'Quant', mode: 'practice', time: '07:00', repeat: { kind: 'daily' }, durationMinutes: 30, enabled: true, createdAt: 1, updatedAt: 1 });
    const task = addCustomTask('2026-12-07', 'Revise formulas')!;
    recordSession({ kind: 'mock', questions: 3, correct: 1 });
    localStorage.setItem(LAST_PREFS_KEY, JSON.stringify({ examType: 'SSC CGL', className: 'Graduate', language: 'Hindi' }));
    localStorage.setItem('edu_quest_all_keys', JSON.stringify({ google: 'secret-key' }));

    const cloud = fakeCloud();
    const engine = new SyncEngine(cloud.backend);
    engine.start(() => {});
    await engine.signUp('student@example.com', 'secret1', 'Asha');
    await settle(engine);
    await engine.push(true);
    await settle(engine);

    expect(cloud.docs.state?.slots['slot-a'].time).toBe('07:00');
    expect(cloud.docs.state?.prefs?.examType).toBe('SSC CGL');
    expect(Object.keys(cloud.docs.papers)).toEqual([paper.id]);
    expect(Object.values(cloud.docs.buckets).flat()).toHaveLength(2);
    expect(JSON.stringify(cloud.docs)).not.toContain('secret-key'); // AI keys never leave the device
    expect(getDirty()).toEqual([]);
    const writesAfterUpload = cloud.counts.writes;
    expect(cloud.counts.commits).toBeLessThanOrEqual(2);

    // "Clear storage", reinstall, sign in again.
    engine.stop();
    wipeDevice();
    expect(Object.keys(loadMistakes())).toHaveLength(0);
    let restoredCalls = 0;
    const fresh = new SyncEngine(cloud.backend);
    fresh.start(() => { restoredCalls++; });
    await fresh.signIn('student@example.com', 'secret1');
    await settle(fresh);

    expect(restoredCalls).toBeGreaterThan(0);
    expect(Object.keys(loadMistakes())).toHaveLength(2);
    expect(loadSlots()['slot-a'].time).toBe('07:00');
    expect(loadTasks()[task.id]?.title).toBe('Revise formulas');
    expect(getGame().totals.mock).toBe(1);
    expect((await listLocalPapers()).map(p => p.id)).toEqual([paper.id]);
    expect(JSON.parse(localStorage.getItem(LAST_PREFS_KEY)!).language).toBe('Hindi');
    expect(fresh.getStatus().restored).toMatchObject({ papers: 1, mistakes: 2, slots: 1 });
    // A restore is reads only: 1 state + changed buckets + papers.
    expect(cloud.counts.writes).toBe(writesAfterUpload);
  });

  it('a second pull with nothing new costs one read', async () => {
    const cloud = fakeCloud();
    const engine = new SyncEngine(cloud.backend);
    engine.start(() => {});
    logPaperMistakes(makeLocalPaper({ examType: 'X', mode: 'practice', score: 0, total: 1, questions: [q('9')], userAnswers: [0] }));
    await engine.signUp('a@b.c', 'secret1');
    await settle(engine);
    await engine.push(true);
    await settle(engine);
    const before = cloud.counts.reads;
    await engine.pull();
    await settle(engine);
    expect(cloud.counts.reads - before).toBe(1);
  });

  it('pushes are throttled to one a minute', async () => {
    const cloud = fakeCloud();
    const engine = new SyncEngine(cloud.backend);
    engine.start(() => {});
    await engine.signUp('a@b.c', 'secret1');
    await settle(engine);
    await engine.push(true);
    const commits = cloud.counts.commits;
    saveSlot({ id: 's', topic: 'GK', mode: 'practice', time: '08:00', repeat: { kind: 'daily' }, durationMinutes: 10, enabled: true, createdAt: 1, updatedAt: 2 });
    await engine.push(); // too soon: rescheduled, not sent
    expect(cloud.counts.commits).toBe(commits);
    expect(BUDGET.minPushGapMs).toBeGreaterThanOrEqual(60000);
    engine.stop();
  });

  it('merges topic progress by best mastery and latest practice', () => {
    const m = mergeTopicProgress(
      [{ topicId: 't', masteryLevel: 40, lastPracticed: 5, attempts: 2 }],
      [{ topicId: 't', masteryLevel: 70, lastPracticed: 3, attempts: 1 }]);
    expect(m).toEqual([{ topicId: 't', masteryLevel: 70, lastPracticed: 5, attempts: 2 }]);
  });

  it('explains Firebase errors in plain words', () => {
    expect(friendlyError({ code: 'auth/operation-not-allowed' })).toMatch(/not switched on/);
    expect(friendlyError({ code: 'auth/invalid-credential' })).toMatch(/wrong/);
    expect(friendlyError({ code: 'resource-exhausted' })).toMatch(/tomorrow/);
    // Android: the shell names what Google needs registered.
    expect(friendlyError(new Error('Google sign-in is not set up for this app yet. Register package com.eduquestai.prep with SHA-1 8F:1B:04 (Firebase > Project settings > Add app > Android). [TYPE_NO_CREDENTIAL: 10]')))
      .toBe("Google sign-in isn't switched on for this app yet; use email for now. Setup: package com.eduquestai.prep, SHA-1 8F:1B:04.");
    expect(friendlyError({ code: 'google-token-rejected' })).toMatch(/Firebase did not accept/);
  });
});

/** A cloud with several accounts; commits land under the signed-in uid. */
function multiCloud(opts: { refuse?: (p: LocalExamPaper) => boolean } = {}) {
  const byUid: Record<string, { state: RemoteState | null; buckets: Record<number, MistakeItem[]>; papers: Record<string, LocalExamPaper> }> = {};
  const space = (uid: string) => (byUid[uid] ||= { state: null, buckets: {}, papers: {} });
  let userCb: ((u: CloudUser | null) => void) | null = null;
  const as = (uid: string): CloudUser => ({ uid, email: `${uid}@example.com`, displayName: uid });
  const backend: SyncBackend = {
    name: 'multi',
    onUser(cb) { userCb = cb; cb(null); return () => { userCb = null; }; },
    async signUp(email) { const u = as(email.split('@')[0]); setTimeout(() => userCb?.(u)); return u; },
    async signIn(email) { const u = as(email.split('@')[0]); setTimeout(() => userCb?.(u)); return u; },
    async signInWithGoogle() { throw new Error('n/a'); },
    async resumeGoogle() { return null; },
    async updateDisplayName() {},
    async resetPassword() {},
    async signOut() { userCb?.(null); },
    async pullState(uid) { const s = space(uid).state; return s ? JSON.parse(JSON.stringify(s)) : null; },
    async pullBuckets(uid, buckets) { return Object.fromEntries(buckets.map(b => [b, space(uid).buckets[b] || []])); },
    async pullPapers(uid, ids) { return ids.map(id => space(uid).papers[id]).filter(Boolean); },
    async commit(uid, p: CommitPayload) {
      if ((p.papers || []).some(x => opts.refuse?.(x))) throw Object.assign(new Error('too large'), { code: 'invalid-argument' });
      const d = space(uid);
      if (p.state) d.state = JSON.parse(JSON.stringify(p.state));
      Object.entries(p.buckets || {}).forEach(([b, items]) => { d.buckets[+b] = JSON.parse(JSON.stringify(items)); });
      (p.papers || []).forEach(x => { d.papers[x.id] = JSON.parse(JSON.stringify(x)); });
    },
  };
  return { backend, byUid };
}

describe('accounts are kept apart (1.0.17)', () => {
  it("a different account signing in never receives the previous account's data", async () => {
    const cloud = multiCloud();
    const engine = new SyncEngine(cloud.backend);
    engine.start(() => {});
    // Account A studies and backs up.
    await engine.signUp('alice@example.com', 'secret1');
    await settle(engine);
    const paper = makeLocalPaper({ examType: 'SSC CGL', mode: 'mock', score: 0, total: 1, questions: [q('a1')], userAnswers: [0] });
    await saveLocalPaper(paper);
    markDirty(`p:${paper.id}`);
    logPaperMistakes(paper);
    saveSlot({ id: 'slot-alice', topic: 'Quant', mode: 'practice', time: '07:00', repeat: { kind: 'daily' }, durationMinutes: 30, enabled: true, createdAt: 1, updatedAt: 1 });
    await engine.push(true);
    await settle(engine);
    expect(Object.keys(cloud.byUid.alice.papers)).toEqual([paper.id]);

    // Alice signs out, Bob signs in on the same phone.
    await engine.signOut();
    await engine.signIn('bob@example.com', 'secret2');
    await settle(engine);
    await engine.push(true);
    await settle(engine);

    expect(loadSlots()['slot-alice']).toBeUndefined();
    expect(Object.keys(loadMistakes())).toHaveLength(0);
    expect(await listLocalPapers()).toHaveLength(0);
    expect(Object.keys(cloud.byUid.bob?.papers || {})).toHaveLength(0);
    expect(cloud.byUid.bob?.state?.slots['slot-alice']).toBeUndefined();

    // Alice comes back: her data is restored from her account.
    await engine.signOut();
    await engine.signIn('alice@example.com', 'secret1');
    await settle(engine);
    expect(loadSlots()['slot-alice'].time).toBe('07:00');
    expect((await listLocalPapers()).map(p => p.id)).toEqual([paper.id]);
  });

  it('a paper the cloud refuses is set aside and the rest still backs up', async () => {
    const cloud = multiCloud({ refuse: p => p.topicName === 'huge' });
    const good = makeLocalPaper({ examType: 'X', mode: 'practice', score: 1, total: 1, questions: [q('g')], userAnswers: [2], timestamp: 1000 });
    const bad = makeLocalPaper({ examType: 'X', mode: 'practice', topicName: 'huge', score: 1, total: 1, questions: [q('b')], userAnswers: [2], timestamp: 2000 });
    await saveLocalPaper(good);
    await saveLocalPaper(bad);
    const engine = new SyncEngine(cloud.backend);
    engine.start(() => {});
    await engine.signUp('carol@example.com', 'secret3');
    await settle(engine);
    await engine.push(true);
    await settle(engine);
    expect(Object.keys(cloud.byUid.carol.papers)).toEqual([good.id]);
    expect(cloud.byUid.carol.state?.paperIndex.map(p => p.id)).not.toContain(bad.id);
    expect(getDirty().filter(k => k.startsWith('p:'))).toEqual([]);
    expect(engine.getStatus().phase).not.toBe('error');
  });
});
