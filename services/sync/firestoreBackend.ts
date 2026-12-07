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
import { auth, db, googleProvider } from '../../firebase';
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

const toUser = (u: { uid: string; email: string | null; displayName: string | null }): CloudUser =>
  ({ uid: u.uid, email: u.email, displayName: u.displayName });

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
    return snap.exists() ? (snap.data() as RemoteState) : null;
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
      return snap.exists() ? (snap.data() as LocalExamPaper) : null;
    }));
    return papers.filter((p): p is LocalExamPaper => !!p);
  },

  async commit(uid, payload: CommitPayload) {
    const batch = writeBatch(db);
    if (payload.state) batch.set(doc(db, 'users', uid, 'sync', 'state'), clean(payload.state));
    Object.entries(payload.buckets || {}).forEach(([b, items]) => {
      batch.set(doc(db, 'users', uid, 'mistakes', `b${b}`), { items: clean(Object.fromEntries(items.map(m => [m.id, m]))) });
    });
    (payload.papers || []).forEach(p => batch.set(doc(db, 'users', uid, 'papers', p.id), slimPaper(p)));
    await batch.commit();
  },
};
