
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
    
    // If no other scores, base it purely on accuracy but keep it dynamic
    if (scores.length === 0) {
      return Math.max(0.1, Math.min(99.9, accuracy));
    }

    const below = scores.filter(s => s.accuracy < accuracy).length;
    const same = scores.filter(s => s.accuracy === accuracy).length;
    
    // Rank-based percentile: what percentage of people did I do as well as or better than?
    const rankPercentile = ((below + same) / scores.length) * 100;
    
    // For small sample sizes, rank-based percentile can be misleading (e.g., first user with 0% score).
    // We blend the rank-based percentile with the actual accuracy to provide a more intuitive "Global" feel.
    // As the sample size grows, we trust the rank more.
    const sampleWeight = Math.min(1, scores.length / 50); // Fully trust rank at 50+ scores
    let percentileValue = (rankPercentile * sampleWeight) + (accuracy * (1 - sampleWeight));
    
    // If you're at the very top, we want to show a high but dynamic-looking number
    if (percentileValue >= 99.9 && accuracy < 100) {
      percentileValue = 99.8;
    }
    
    return Math.max(0.1, Math.min(99.9, percentileValue));
  } catch (error) {
    console.error("Error fetching ranking:", error);
    return 0; // Fallback
  }
};
