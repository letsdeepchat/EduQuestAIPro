import type { MistakeItem } from '../study/mistakes';
import type { StudySlot } from '../study/timetable';
import type { PlanTask } from '../study/tasks';
import type { GameState } from '../study/gamification';
import type { Course, MemoryNote, StudySettings } from '../study/store';
import type { LocalExamPaper } from '../localHistory';
import type { CachedPaper } from '../paperCache';
import type { AttemptRecord, SyllabusData, TopicProgress, UserPreferences } from '../../types';

export interface CloudUser {
  uid: string;
  email: string | null;
  displayName?: string | null;
}

/** Exam setup without anything secret (API keys never leave the device). */
export type SyncedPrefs = Pick<UserPreferences, 'language' | 'className' | 'examType' | 'subject' | 'state'>;

/**
 * The one small document per student (users/{uid}/sync/state). Read once per
 * app start; tells the device which mistake buckets and papers changed.
 */
export interface RemoteState {
  schema: 1;
  updatedAt: number;
  deviceId: string;
  /** Mistake bucket -> last change time. */
  bucketRevs: Record<string, number>;
  /** Newest papers first: id and time (latest 200). */
  paperIndex: { id: string; t: number }[];
  game: GameState | null;
  slots: Record<string, StudySlot>;
  /** Today's-plan ticks and own tasks (last 60 days). Absent in older docs. */
  tasks?: Record<string, PlanTask>;
  /** Lens memory notes (newest 300). Absent in older docs. */
  notes?: Record<string, MemoryNote>;
  /** Study Plan courses. Absent in older docs. */
  courses?: Record<string, Course>;
  settings: StudySettings | null;
  topicProgress: TopicProgress[];
  attempts: AttemptRecord[];
  prefs: SyncedPrefs | null;
  profile: { displayName?: string; createdAt?: number };
}

/** Shape of the library documents. Readers accept any version and take what they can check. */
export const LIBRARY_SCHEMA = 1;

/** One course syllabus with its topics (users/{uid}/papers/lib-syl-<id>). */
export interface SyllabusBackup {
  id: string;
  /** The exam setup it belongs to (services/syllabus syllabusCacheKey). */
  key: string;
  at: number;
  data: SyllabusData;
  /** Text of the student's own files, when the syllabus was built from them: it can't be found again without it. */
  context?: string;
}

/**
 * What the backup holds besides the state document: course syllabuses, and
 * the generated practice and mock papers (attempted, half-done, unopened, and
 * the sets written ahead). Kept apart from RemoteState so that an older app
 * version, which rewrites that whole document, can't drop it.
 */
export interface LibraryIndex {
  schema: number;
  /** Generated paper id -> its updatedAt; `ready` marks a set written ahead. */
  sets: Record<string, { t: number; ready?: boolean }>;
  syllabuses: Record<string, { t: number }>;
}

/** Only what changed; entries not named here stay as they are in the cloud. */
export interface LibraryCommit {
  sets: CachedPaper[];
  syllabuses: SyllabusBackup[];
  removedSets: string[];
}

export interface CommitPayload {
  state?: RemoteState;
  buckets?: Record<number, MistakeItem[]>;
  papers?: LocalExamPaper[];
}

/**
 * The remote side of sync. Firestore today (services/sync/firestoreBackend.ts);
 * a Supabase backend would implement the same six calls.
 */
export interface SyncBackend {
  readonly name: string;
  onUser(cb: (user: CloudUser | null) => void): () => void;
  signUp(email: string, password: string, displayName?: string): Promise<CloudUser>;
  signIn(email: string, password: string): Promise<CloudUser>;
  /** One-tap Google (native ID token in the Android app, popup on the web). */
  signInWithGoogle(): Promise<CloudUser>;
  /** Completes a Google sign-in that returned after the app was restarted. */
  resumeGoogle(): Promise<CloudUser | null>;
  updateDisplayName(name: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  signOut(): Promise<void>;
  /** 1 read. */
  pullState(uid: string): Promise<RemoteState | null>;
  /** 1 read per bucket. */
  pullBuckets(uid: string, buckets: number[]): Promise<Record<number, MistakeItem[]>>;
  /** 1 read per paper. */
  pullPapers(uid: string, ids: string[]): Promise<LocalExamPaper[]>;
  /** One atomic batch; 1 write per document. */
  commit(uid: string, payload: CommitPayload): Promise<void>;
  /** 1 read. null when this account has no library yet. */
  pullLibrary?(uid: string): Promise<LibraryIndex | null>;
  /** 1 read per paper. */
  pullSets?(uid: string, ids: string[]): Promise<unknown[]>;
  /** 1 read per syllabus. */
  pullSyllabuses?(uid: string, ids: string[]): Promise<unknown[]>;
  /** One atomic batch: 1 write per document, plus 1 for the index. */
  commitLibrary?(uid: string, change: LibraryCommit): Promise<void>;
}
