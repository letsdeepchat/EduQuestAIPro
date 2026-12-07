import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question } from '../../types';
import type { MistakeItem } from '../study/mistakes';
import { logPaperMistakes } from '../study/mistakes';
import { getDirty, loadMistakes, loadSlots, loadTasks, resetStudyStoreForTests, saveSlot } from '../study/store';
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
  });
});
