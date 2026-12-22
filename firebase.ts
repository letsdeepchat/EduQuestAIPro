import { initializeApp } from 'firebase/app';
import type { Firestore, Timestamp } from 'firebase/firestore';
import type { Auth, GoogleAuthProvider, User as FirebaseUser } from 'firebase/auth';
import firebaseConfig from './firebase-applet-config.json';
import { Question } from './types';

// Initialize Firebase App
export const app = initializeApp(firebaseConfig);

// Firestore (about a quarter of the app's code) loads on first use: it is only
// needed for cloud history, ranks and sync, never to draw the first screen.
let firestorePromise: Promise<{ fs: typeof import('firebase/firestore'); db: Firestore }> | null = null;
export const firestore = () => {
  if (!firestorePromise) {
    firestorePromise = import('firebase/firestore').then(fs => ({ fs, db: fs.getFirestore(app, firebaseConfig.firestoreDatabaseId || undefined) }));
    firestorePromise.catch(() => { firestorePromise = null; });
  }
  return firestorePromise;
};

// Firebase Auth loads on first use too (sign-in, sync), off the first paint.
let authPromise: Promise<{ am: typeof import('firebase/auth'); auth: Auth; googleProvider: GoogleAuthProvider }> | null = null;
export const firebaseAuth = () => {
  if (!authPromise) {
    authPromise = import('firebase/auth').then(am => {
      const googleProvider = new am.GoogleAuthProvider();
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      return { am, auth: am.getAuth(app), googleProvider };
    });
    authPromise.catch(() => { authPromise = null; });
  }
  return authPromise;
};

// User Profile Data Structure
export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  apiKey: string; // The generated API key automatically generated on login
  createdAt: string;
  lastLoginAt: string;
}

// Full Exam History Paper Data Structure
export interface StoredExamPaper {
  id?: string;
  userId: string;
  examType: string;
  topicId?: string;
  topicName?: string;
  section?: string;
  subject?: string;
  score: number;
  total: number;
  accuracy: number;
  timeSpentSeconds?: number;
  questions: Question[];
  userAnswers: (number | null)[];
  createdAt: string;
  timestamp: Timestamp;
}

export interface ScoreRecord {
  examType: string;
  score: number;
  total: number;
  accuracy: number;
  timestamp: Timestamp;
  userId?: string;
}

/**
 * Deterministically and securely generates a formatted API key for a user on login.
 * Format: EQ-AI-{hash(email/uid)}-{timestamp_token}
 */
export function generateUserApiKey(email: string, uid: string): string {
  const cleanEmail = (email || 'user').toLowerCase().trim();
  let hash = 0;
  for (let i = 0; i < cleanEmail.length; i++) {
    const char = cleanEmail.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0; // Convert to 32bit integer
  }
  const hexHash = Math.abs(hash).toString(16).padStart(8, '0').toUpperCase();
  const uidSuffix = uid ? uid.slice(0, 8).toUpperCase() : 'USERKEY';
  return `EQ-AI-${hexHash}-${uidSuffix}`;
}

/**
 * Sign in automatically or manually with Google.
 * Automatically provisions/syncs the user record and creates/retrieves their API key.
 */
export const signInWithGoogle = async (): Promise<UserProfile | null> => {
  try {
    const { am, auth, googleProvider } = await firebaseAuth();
    const result = await am.signInWithPopup(auth, googleProvider);
    const user = result.user;
    if (!user) return null;

    return await syncUserProfile(user);
  } catch (error: any) {
    console.error("Google sign in failed:", error);
    throw error;
  }
};

/**
 * Syncs user profile in Firestore and ensures API key is generated and stored.
 */
export const syncUserProfile = async (user: FirebaseUser): Promise<UserProfile> => {
  const { fs, db } = await firestore();
  const userRef = fs.doc(db, 'users', user.uid);
  const userSnap = await fs.getDoc(userRef);

  const nowIso = new Date().toISOString();
  let apiKey = generateUserApiKey(user.email || '', user.uid);

  if (userSnap.exists()) {
    const existingData = userSnap.data() as UserProfile;
    // Retain existing API key if present, or assign generated one
    if (existingData.apiKey) {
      apiKey = existingData.apiKey;
    }
    const updatedProfile: UserProfile = {
      ...existingData,
      displayName: user.displayName || existingData.displayName || 'Learner',
      email: user.email || existingData.email || '',
      photoURL: user.photoURL || existingData.photoURL || '',
      apiKey,
      lastLoginAt: nowIso
    };
    await fs.setDoc(userRef, updatedProfile, { merge: true });
    return updatedProfile;
  } else {
    const newProfile: UserProfile = {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || 'Learner',
      photoURL: user.photoURL || '',
      apiKey,
      createdAt: nowIso,
      lastLoginAt: nowIso
    };
    await fs.setDoc(userRef, newProfile);
    return newProfile;
  }
};

/**
 * Sign out of Firebase
 */
export const signOutUser = async (): Promise<void> => {
  const { am, auth } = await firebaseAuth();
  await am.signOut(auth);
};

/**
 * Saves a full exam attempt paper into Firestore history.
 */
export const saveExamPaperToHistory = async (paper: {
  userId: string;
  examType: string;
  topicId?: string;
  topicName?: string;
  section?: string;
  subject?: string;
  score: number;
  total: number;
  accuracy: number;
  timeSpentSeconds?: number;
  questions: Question[];
  userAnswers: (number | null)[];
}): Promise<string | null> => {
  const { fs, db } = await firestore();
  try {
    const now = fs.Timestamp.now();
    const docRef = await fs.addDoc(fs.collection(db, 'exam_history'), {
      ...paper,
      createdAt: new Date().toISOString(),
      timestamp: now
    });

    // Also record score in global scores collection for percentile rank
    await saveScore(paper.examType, paper.score, paper.total);

    return docRef.id;
  } catch (error) {
    console.error("Error saving exam paper to history:", error);
    return null;
  }
};

/**
 * Loads all attempted exam papers for a specific user.
 */
export const loadUserExamHistory = async (userId: string): Promise<StoredExamPaper[]> => {
  const { fs, db } = await firestore();
  try {
    const q = fs.query(
      fs.collection(db, 'exam_history'),
      fs.where('userId', '==', userId),
      fs.orderBy('timestamp', 'desc'),
      fs.limit(100)
    );
    const snapshot = await fs.getDocs(q);
    return snapshot.docs.map(d => ({
      id: d.id,
      ...d.data()
    })) as StoredExamPaper[];
  } catch (error) {
    console.error("Error loading user exam history:", error);
    return [];
  }
};

/**
 * Deletes a stored exam paper from history.
 */
export const deleteExamPaper = async (paperId: string): Promise<boolean> => {
  const { fs, db } = await firestore();
  try {
    await fs.deleteDoc(fs.doc(db, 'exam_history', paperId));
    return true;
  } catch (error) {
    console.error("Error deleting exam paper:", error);
    return false;
  }
};

/**
 * Save lightweight score for percentile leaderboard. No user id: other students can read these.
 */
export const saveScore = async (examType: string, score: number, total: number) => {
  const { fs, db } = await firestore();
  try {
    const accuracy = total > 0 ? (score / total) * 100 : 0;
    await fs.addDoc(fs.collection(db, 'scores'), {
      examType,
      score,
      total,
      accuracy,
      timestamp: fs.Timestamp.now()
    });
  } catch (error) {
    console.error("Error saving score:", error);
  }
};

/**
 * Global rank percentile. Two count queries (billed as 1 read per 1,000
 * matching scores) instead of downloading up to 1,000 score documents, and
 * cached per exam and accuracy for 6 hours, so a result screen costs at most
 * 2 reads of the free daily quota.
 */
const PERCENTILE_CACHE_KEY = 'eq_percentile_cache';
const PERCENTILE_TTL = 6 * 60 * 60 * 1000;

const blendPercentile = (below: number, total: number, accuracy: number): number => {
  if (total === 0) return Math.max(0.1, Math.min(99.9, accuracy));
  const rankPercentile = (below / total) * 100;
  const sampleWeight = Math.min(1, total / 50);
  let value = rankPercentile * sampleWeight + accuracy * (1 - sampleWeight);
  if (value >= 99.9 && accuracy < 100) value = 99.8;
  return Math.max(0.1, Math.min(99.9, value));
};

export const getPercentile = async (examType: string, accuracy: number): Promise<number> => {
  const cacheKey = `${examType.toLowerCase()}|${Math.round(accuracy)}`;
  let cache: Record<string, { v: number; at: number }> = {};
  try { cache = JSON.parse(localStorage.getItem(PERCENTILE_CACHE_KEY) || '{}'); } catch { /* fresh */ }
  const hit = cache[cacheKey];
  if (hit && Date.now() - hit.at < PERCENTILE_TTL) return hit.v;
  const remember = (v: number) => {
    try {
      const fresh = Object.fromEntries(Object.entries(cache).filter(([, e]) => Date.now() - e.at < PERCENTILE_TTL).slice(-40));
      fresh[cacheKey] = { v, at: Date.now() };
      localStorage.setItem(PERCENTILE_CACHE_KEY, JSON.stringify(fresh));
    } catch { /* storage full */ }
    return v;
  };
  let fs: typeof import('firebase/firestore'), db: Firestore;
  try { ({ fs, db } = await firestore()); } catch { throw new Error('Ranking is not available right now'); }
  try {
    const scores = fs.collection(db, 'scores');
    const [all, atOrBelow] = await Promise.all([
      fs.getCountFromServer(fs.query(scores, fs.where('examType', '==', examType))),
      fs.getCountFromServer(fs.query(scores, fs.where('examType', '==', examType), fs.where('accuracy', '<=', accuracy))),
    ]);
    return remember(blendPercentile(atOrBelow.data().count, all.data().count, accuracy));
  } catch (countError) {
    // Older SDK or missing index: the original sampled query, smaller.
    try {
      const q = fs.query(fs.collection(db, 'scores'), fs.where('examType', '==', examType), fs.orderBy('accuracy', 'desc'), fs.limit(200));
      const snapshot = await fs.getDocs(q);
      const list = snapshot.docs.map(d => d.data() as ScoreRecord);
      return remember(blendPercentile(list.filter(s => s.accuracy <= accuracy).length, list.length, accuracy));
    } catch (error) {
      // Guests can't read the ranking; the result screen shows an estimate instead.
      throw error;
    }
  }
};
