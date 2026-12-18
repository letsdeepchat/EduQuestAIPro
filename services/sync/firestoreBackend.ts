/**
 * Firestore + Firebase Auth (email/password) implementation of SyncBackend.
 *
 * Layout, all owner-only (firestore.rules):
 *   users/{uid}/sync/state           RemoteState: profile, timetable, streaks, badges, progress
 *   users/{uid}/mistakes/b{0..15}    { items: { [id]: MistakeItem } }, 16 buckets by id hash
 *   users/{uid}/papers/{paperId}     one finished paper (questions, answers, solutions)
 *
 * Email/password works inside the Android WebView (no popup), unlike Google
 * sign-in, so the same code serves the APK and the web.
 */
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithCredential,
  signInWithPopup,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, writeBatch } from 'firebase/firestore';
import { firebaseAuth, firestore } from '../../firebase';
import { hasNativeGoogle, nativeGoogleIdToken, pendingNativeGoogleIdToken } from './googleSignIn';
import type { MistakeItem } from '../study/mistakes';
import type { LocalExamPaper } from '../localHistory';
import type { CloudUser, CommitPayload, RemoteState, SyncBackend } from './types';

/** Firestore rejects undefined; JSON drops it (and any functions). */
const clean = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Generated question images are large data URLs and can be drawn again. */
const slimPaper = (p: LocalExamPaper): LocalExamPaper => clean({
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

export const firestoreBackend: SyncBackend = {
  name: 'Firebase',

  onUser(cb) {
    let off: (() => void) | null = null;
    let stopped = false;
    firebaseAuth().then(({ auth }) => {
      if (!stopped) off = onAuthStateChanged(auth, u => cb(u ? toUser(u) : null));
    }).catch(() => cb(null));
    return () => { stopped = true; off?.(); };
  },

  async signUp(email, password, displayName) {
    const { auth } = await firebaseAuth();
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName?.trim()) await updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
    return toUser({ ...cred.user, displayName: displayName?.trim() || cred.user.displayName });
  },

  async signIn(email, password) {
    const { auth } = await firebaseAuth();
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    return toUser(cred.user);
  },

  async signInWithGoogle() {
    const { auth, googleProvider } = await firebaseAuth();
    if (hasNativeGoogle()) {
      const idToken = await nativeGoogleIdToken();
      const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken)).catch((e: any) => {
        if (/invalid-credential|invalid-idp-response/.test(String(e?.code))) throw Object.assign(new Error(e.message), { code: 'google-token-rejected' });
        throw e;
      });
      return toUser(cred.user);
    }
    const cred = await signInWithPopup(auth, googleProvider);
    return toUser(cred.user);
  },

  async resumeGoogle() {
    const { auth } = await firebaseAuth();
    const idToken = await pendingNativeGoogleIdToken();
    if (!idToken) return null;
    const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    return toUser(cred.user);
  },

  async updateDisplayName(name) {
    const { auth } = await firebaseAuth();
    if (auth.currentUser) await updateProfile(auth.currentUser, { displayName: name.trim() });
  },

  resetPassword: async email => sendPasswordResetEmail((await firebaseAuth()).auth, email.trim()),

  signOut: async () => signOut((await firebaseAuth()).auth),

  async pullState(uid) {
    const { db } = await firestore();
    const snap = await getDoc(doc(db, 'users', uid, 'sync', 'state'));
    if (!snap.exists()) return null;
    const { ownerUid: _owner, ...state } = snap.data();
    return state as RemoteState;
  },

  async pullBuckets(uid, buckets) {
    const { db } = await firestore();
    const out: Record<number, MistakeItem[]> = {};
    await Promise.all(buckets.map(async b => {
      const snap = await getDoc(doc(db, 'users', uid, 'mistakes', `b${b}`));
      const items = snap.exists() ? (snap.data().items || {}) : {};
      out[b] = Object.values(items) as MistakeItem[];
    }));
    return out;
  },

  async pullPapers(uid, ids) {
    const { db } = await firestore();
    const papers = await Promise.all(ids.map(async id => {
      const snap = await getDoc(doc(db, 'users', uid, 'papers', id));
      if (!snap.exists()) return null;
      const { ownerUid: _owner, ...paper } = snap.data();
      return paper as LocalExamPaper;
    }));
    return papers.filter((p): p is LocalExamPaper => !!p);
  },

  async commit(uid, payload: CommitPayload) {
    const { db } = await firestore();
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
};
