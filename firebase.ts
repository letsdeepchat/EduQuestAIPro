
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

    const lowerScores = scores.filter(s => s.accuracy < accuracy).length;
    const sameScores = scores.filter(s => s.accuracy === accuracy).length;
    
    // Intuitive percentile: (Number of people I did as well as or better than) / Total
    // If I'm tied for top, I should be at 99.9%
    const betterOrEqual = scores.filter(s => s.accuracy <= accuracy).length;
    const percentile = (betterOrEqual / scores.length) * 100;
    
    return Math.max(5, Math.min(99.9, percentile));
  } catch (error) {
    console.error("Error fetching ranking:", error);
    return 0; // Fallback
  }
};
