/**
 * Firestore + Firebase Auth (email/password) implementation of SyncBackend.
 *
 * Layout, all owner-only (firestore.rules):
 *   users/{uid}/sync/state           RemoteState: profile, timetable, streaks, badges, progress
 *   users/{uid}/mistakes/b{0..15}    { items: { [id]: MistakeItem } }, 16 buckets by id hash
 *   users/{uid}/papers/{paperId}     one finished paper (questions, answers, solutions)
 *   users/{uid}/papers/lib-index     LibraryIndex: which of the two below exist, and how new they are
 *   users/{uid}/papers/lib-set-{id}  one generated practice or mock paper, with the answers so far
 *   users/{uid}/papers/lib-syl-{id}  one course syllabus
 *
 * The lib-* documents share the papers collection, and carry a `questions`
 * list, because every version of the published rules since 1.0.14 allows
 * exactly that: the backup works without publishing new rules.
 *
 * Email/password works inside the Android WebView (no popup), unlike Google
 * sign-in, so the same code serves the APK and the web.
 */
import {
  GoogleAuthProvider,
  getAuth,
  createUserWithEmailAndPassword,
  signInWithCredential,
  signInWithPopup,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { deleteField, doc, getDoc, getFirestore, writeBatch } from 'firebase/firestore';
import { app } from '../../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { hasNativeGoogle, nativeGoogleIdToken, pendingNativeGoogleIdToken } from './googleSignIn';
import type { MistakeItem } from '../study/mistakes';
import type { LocalExamPaper } from '../localHistory';
import { mapLimit } from '../../lib/async';
import { LIBRARY_SCHEMA, type CloudUser, type CommitPayload, type LibraryIndex, type RemoteState, type SyncBackend } from './types';

// Same Firebase app, project and sign-in setup as 1.0.19 (this module itself loads lazily).
const auth = getAuth(app);
const db = getFirestore(app, (firebaseConfig as any).firestoreDatabaseId || undefined);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

/** Firestore rejects undefined; JSON drops it (and any functions). */
const clean = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Generated question images are large data URLs and can be drawn again. */
const slimPaper = <T extends Pick<LocalExamPaper, 'questions'>>(p: T): T => clean({
  ...p,
  questions: p.questions.map(q => (q.imageUrl?.startsWith('data:') ? { ...q, imageUrl: undefined } : q)),
});

/** Mistakes carry a copy of the question; drop generated images there too. */
const slimMistake = (m: MistakeItem): MistakeItem => clean(
  m.question?.imageUrl?.startsWith('data:') ? { ...m, question: { ...m.question, imageUrl: undefined } } : m,
);

/** Firestore's document limit is 1 MiB; refuse early with a clear code so one paper can be set aside. */
const MAX_DOC_BYTES = 1_000_000;
const checkSize = (what: string, data: unknown) => {
  const bytes = new Blob([JSON.stringify(data)]).size;
  if (bytes > MAX_DOC_BYTES) throw Object.assign(new Error(`${what} is too large to back up (${Math.round(bytes / 1024)} KB)`), { code: 'invalid-argument' });
};

const toUser = (u: { uid: string; email: string | null; displayName: string | null }): CloudUser =>
  ({ uid: u.uid, email: u.email, displayName: u.displayName });

const libDoc = (uid: string, id: string) => doc(db, 'users', uid, 'papers', `lib-${id}`);

/** Documents by id, a few at a time; missing ones are left out, a failed read fails the call. */
async function readLib(uid: string, ids: string[]): Promise<unknown[]> {
  const read = await mapLimit(ids, 6, async id => {
    const snap = await getDoc(libDoc(uid, id));
    return snap.exists() ? snap.data() : null;
  });
  return read.flatMap(r => {
    if (r.status === 'rejected') throw r.reason;
    return r.value ? [r.value] : [];
  });
}

export const firestoreBackend: SyncBackend = {
  name: 'Firebase',

  onUser(cb) {
    return onAuthStateChanged(auth, u => cb(u ? toUser(u) : null));
  },

  async signUp(email, password, displayName) {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName?.trim()) await updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
    return toUser({ ...cred.user, displayName: displayName?.trim() || cred.user.displayName });
  },

  async signIn(email, password) {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    return toUser(cred.user);
  },

  async signInWithGoogle() {
    if (hasNativeGoogle()) {
      const idToken = await nativeGoogleIdToken();
      const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
      return toUser(cred.user);
    }
    const cred = await signInWithPopup(auth, googleProvider);
    return toUser(cred.user);
  },

  async resumeGoogle() {
    const idToken = await pendingNativeGoogleIdToken();
    if (!idToken) return null;
    const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    return toUser(cred.user);
  },

  async updateDisplayName(name) {
    if (auth.currentUser) await updateProfile(auth.currentUser, { displayName: name.trim() });
  },

  resetPassword: email => sendPasswordResetEmail(auth, email.trim()),

  signOut: () => signOut(auth),

  async pullState(uid) {
    const snap = await getDoc(doc(db, 'users', uid, 'sync', 'state'));
    if (!snap.exists()) return null;
    const { ownerUid: _owner, ...state } = snap.data();
    return state as RemoteState;
  },

  async pullBuckets(uid, buckets) {
    const out: Record<number, MistakeItem[]> = {};
    await Promise.all(buckets.map(async b => {
      const snap = await getDoc(doc(db, 'users', uid, 'mistakes', `b${b}`));
      const items = snap.exists() ? (snap.data().items || {}) : {};
      out[b] = Object.values(items) as MistakeItem[];
    }));
    return out;
  },

  async pullPapers(uid, ids) {
    const papers = await Promise.all(ids.map(async id => {
      const snap = await getDoc(doc(db, 'users', uid, 'papers', id));
      if (!snap.exists()) return null;
      const { ownerUid: _owner, ...paper } = snap.data();
      return paper as LocalExamPaper;
    }));
    return papers.filter((p): p is LocalExamPaper => !!p);
  },

  async commit(uid, payload: CommitPayload) {
    const batch = writeBatch(db);
    // Every document lives under users/{uid}: the rules only let that signed-in user touch it.
    if (payload.state) {
      const state = clean({ ...payload.state, ownerUid: uid });
      checkSize('Progress', state);
      batch.set(doc(db, 'users', uid, 'sync', 'state'), state);
    }
    Object.entries(payload.buckets || {}).forEach(([b, items]) => {
      const data = { ownerUid: uid, items: Object.fromEntries(items.map(m => [m.id, slimMistake(m)])) };
      checkSize('Mistakes', data);
      batch.set(doc(db, 'users', uid, 'mistakes', `b${b}`), data);
    });
    (payload.papers || []).forEach(p => {
      const data = { ...slimPaper(p), ownerUid: uid };
      checkSize('A paper', data);
      batch.set(doc(db, 'users', uid, 'papers', p.id), data);
    });
    await batch.commit();
  },

  async pullLibrary(uid) {
    const snap = await getDoc(libDoc(uid, 'index'));
    return snap.exists() ? snap.data() as LibraryIndex : null;
  },

  pullSets: (uid, ids) => readLib(uid, ids.map(id => `set-${id}`)),
  pullSyllabuses: (uid, ids) => readLib(uid, ids.map(id => `syl-${id}`)),

  async commitLibrary(uid, { sets, syllabuses, removedSets }) {
    const batch = writeBatch(db);
    const put = (what: string, id: string, value: object) => {
      const data = clean({ ...value, schema: LIBRARY_SCHEMA, ownerUid: uid });
      checkSize(what, data);
      batch.set(libDoc(uid, id), data);
    };
    sets.forEach(p => put('A paper', `set-${p.id}`, slimPaper(p)));
    syllabuses.forEach(s => put('A syllabus', `syl-${s.id}`, { ...s, questions: [] }));
    removedSets.forEach(id => batch.delete(libDoc(uid, `set-${id}`)));
    // Merged field by field, so two devices never overwrite each other's entries.
    batch.set(libDoc(uid, 'index'), {
      schema: LIBRARY_SCHEMA,
      ownerUid: uid,
      questions: [],
      sets: {
        ...Object.fromEntries(sets.map(p => [p.id, { t: p.updatedAt, ready: !!p.prepared }])),
        ...Object.fromEntries(removedSets.map(id => [id, deleteField()])),
      },
      syllabuses: Object.fromEntries(syllabuses.map(s => [s.id, { t: s.at }])),
    }, { merge: true });
    await batch.commit();
  },
};
