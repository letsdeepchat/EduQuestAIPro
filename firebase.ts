
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { getFirestore, collection, addDoc, getDocs, query, where, orderBy, limit, Timestamp } from 'firebase/firestore';
import firebaseConfig from './firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();

export const signIn = () => signInWithPopup(auth, googleProvider);
export const signOutUser = () => auth.signOut();

export interface ScoreRecord {
  userId: string;
  examType: string;
  score: number;
  total: number;
  accuracy: number;
  timestamp: Timestamp;
}

export const saveScore = async (userId: string, examType: string, score: number, total: number) => {
  try {
    const accuracy = (score / total) * 100;
    await addDoc(collection(db, 'scores'), {
      userId,
      examType,
      score,
      total,
      accuracy,
      timestamp: Timestamp.now()
    });
  } catch (error) {
    console.error("Error saving score:", error);
  }
};

export const getPercentile = async (examType: string, accuracy: number): Promise<number> => {
  try {
    const q = query(
      collection(db, 'scores'),
      where('examType', '==', examType),
      orderBy('accuracy', 'desc'),
      limit(1000)
    );
    const snapshot = await getDocs(q);
    const scores = snapshot.docs.map(doc => doc.data() as ScoreRecord);
    
    if (scores.length === 0) return 99.9; // First user
    if (scores.length === 1) return 99.9; // Only current user

    const below = scores.filter(s => s.accuracy < accuracy).length;
    const same = scores.filter(s => s.accuracy === accuracy).length;
    
    // Standard percentile formula: (Below + 0.5 * Same) / Total * 100
    // But for a competitive exam app, users expect "Top X%" or "Better than X%"
    // We'll use: (Number of users with score <= current) / Total * 100
    // And for the very top, we'll use a value close to 100 but not 100.
    
    let percentileValue = ((below + same) / scores.length) * 100;
    
    // If you're at the top, we want to show a high but dynamic-looking number
    if (percentileValue >= 99.9) {
      // Use the score itself to add a tiny bit of variation so it's not always exactly 99.9
      const variation = (accuracy / 1000); 
      percentileValue = 99.9 - (0.1 - variation);
    }
    
    return Math.max(5, Math.min(99.9, percentileValue));
  } catch (error) {
    console.error("Error fetching ranking:", error);
    return 0; // Fallback
  }
};
