import { TopicProgress, AttemptRecord, AIConfig, AIKeyEntry } from '../types';

// In-memory fallback cache in case localStorage is disabled/restricted
const memoryCache: Record<string, string> = {};

// Checked by writing once: doing it on every read meant two extra writes each time.
let available = false;

export function isLocalStorageAvailable(): boolean {
  if (available) return true;
  try {
    const testKey = '__edu_quest_storage_test__';
    window.localStorage.setItem(testKey, testKey);
    window.localStorage.removeItem(testKey);
    available = true;
    return true;
  } catch (e) {
    return false;
  }
}

export function safeGetItem(key: string): string | null {
  try {
    if (isLocalStorageAvailable()) {
      return window.localStorage.getItem(key);
    }
    return memoryCache[key] ?? null;
  } catch (e) {
    console.warn(`[StorageService] Failed to read key "${key}" from localStorage:`, e);
    return memoryCache[key] ?? null;
  }
}

export function safeSetItem(key: string, value: string): boolean {
  try {
    memoryCache[key] = value;
    if (isLocalStorageAvailable()) {
      window.localStorage.setItem(key, value);
      return true;
    }
    return false;
  } catch (e) {
    console.error(`[StorageService] Failed to write key "${key}" to localStorage:`, e);
    return false;
  }
}

export function safeRemoveItem(key: string): void {
  try {
    delete memoryCache[key];
    if (isLocalStorageAvailable()) {
      window.localStorage.removeItem(key);
    }
  } catch (e) {
    console.warn(`[StorageService] Failed to remove key "${key}":`, e);
  }
}

// ------------------- Topic Progress Storage -------------------

const TOPIC_PROGRESS_KEY = 'topic_progress';
const LEGACY_MASTERED_KEY = 'mastered_topics';
const ATTEMPT_HISTORY_KEY = 'edu_quest_history';

/**
 * Validates and sanitizes a TopicProgress array
 */
function sanitizeTopicProgress(raw: any[]): TopicProgress[] {
  if (!Array.isArray(raw)) return [];
  
  return raw
    .filter((item): item is TopicProgress => {
      return (
        item !== null &&
        typeof item === 'object' &&
        typeof item.topicId === 'string' &&
        item.topicId.trim().length > 0 &&
        typeof item.masteryLevel === 'number' &&
        !isNaN(item.masteryLevel)
      );
    })
    .map(item => ({
      topicId: String(item.topicId).trim(),
      lastPracticed: typeof item.lastPracticed === 'number' && !isNaN(item.lastPracticed) 
        ? item.lastPracticed 
        : Date.now(),
      masteryLevel: Math.max(0, Math.min(100, Math.round(item.masteryLevel))),
      attempts: typeof item.attempts === 'number' && item.attempts >= 1 
        ? Math.floor(item.attempts) 
        : 1,
      ...(typeof item.topicName === 'string' && item.topicName.trim() ? { topicName: item.topicName.trim() } : {}),
      ...(typeof item.examType === 'string' && item.examType.trim() ? { examType: item.examType.trim() } : {}),
    }));
}

/**
 * Reads topic progress with robust schema validation and legacy migration fallback
 */
export function loadTopicProgressFromStorage(): { progress: TopicProgress[]; error: string | null } {
  try {
    const raw = safeGetItem(TOPIC_PROGRESS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const sanitized = sanitizeTopicProgress(parsed);
      return { progress: sanitized, error: null };
    }

    // Check legacy migration
    const legacyRaw = safeGetItem(LEGACY_MASTERED_KEY);
    if (legacyRaw) {
      try {
        const ids = JSON.parse(legacyRaw);
        if (Array.isArray(ids)) {
          const migrated: TopicProgress[] = ids
            .filter(id => typeof id === 'string' && id.trim().length > 0)
            .map(id => ({
              topicId: id,
              lastPracticed: Date.now(),
              masteryLevel: 100,
              attempts: 1
            }));
          saveTopicProgressToStorage(migrated);
          return { progress: migrated, error: null };
        }
      } catch (legacyErr) {
        console.warn('[StorageService] Legacy migration parse failed:', legacyErr);
      }
    }

    return { progress: [], error: null };
  } catch (e: any) {
    console.error('[StorageService] Error loading topic progress:', e);
    return { 
      progress: [], 
      error: `Storage warning: Could not load saved topic progress (${e?.message || 'Invalid format'}).` 
    };
  }
}

/**
 * Persists topic progress safely
 */
export function saveTopicProgressToStorage(progress: TopicProgress[]): boolean {
  try {
    const sanitized = sanitizeTopicProgress(progress);
    return safeSetItem(TOPIC_PROGRESS_KEY, JSON.stringify(sanitized));
  } catch (e) {
    console.error('[StorageService] Failed to save topic progress:', e);
    return false;
  }
}

// ------------------- Quiz Attempt History Storage -------------------

function sanitizeAttemptRecords(raw: any[]): AttemptRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is AttemptRecord => {
    return (
      item !== null &&
      typeof item === 'object' &&
      typeof item.id === 'string' &&
      typeof item.score === 'number' &&
      typeof item.total === 'number' &&
      item.total > 0
    );
  }).map(item => ({
    id: String(item.id),
    timestamp: typeof item.timestamp === 'number' ? item.timestamp : Date.now(),
    topicId: item.topicId ? String(item.topicId) : undefined,
    topicName: item.topicName ? String(item.topicName) : undefined,
    section: item.section ? String(item.section) : undefined,
    subject: item.subject ? String(item.subject) : (item.section ? String(item.section) : undefined),
    examType: item.examType ? String(item.examType) : undefined,
    score: Number(item.score),
    total: Number(item.total),
    percentage: Math.round((Number(item.score) / Number(item.total)) * 100),
    timeSpentSeconds: typeof item.timeSpentSeconds === 'number' ? item.timeSpentSeconds : undefined
  }));
}

/**
 * Loads quiz history
 */
export function loadAttemptHistoryFromStorage(): AttemptRecord[] {
  try {
    const raw = safeGetItem(ATTEMPT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizeAttemptRecords(parsed);
  } catch (e) {
    console.warn('[StorageService] Failed to load attempt history:', e);
    return [];
  }
}

/**
 * Saves a new attempt record and returns the updated history
 */
export function recordQuizAttempt(record: Omit<AttemptRecord, 'id' | 'timestamp' | 'percentage'> & { id?: string; timestamp?: number }): {
  history: AttemptRecord[];
  attemptNumber: number;
  previousBestPercentage?: number;
  previousAttemptPercentage?: number;
} {
  const currentHistory = loadAttemptHistoryFromStorage();
  const timestamp = record.timestamp || Date.now();
  const id = record.id || `attempt_${timestamp}_${Math.random().toString(36).substr(2, 6)}`;
  const percentage = Math.round((record.score / record.total) * 100);

  const newRecord: AttemptRecord = {
    ...record,
    id,
    timestamp,
    percentage
  };

  // Find previous attempts for this topic or exam
  const relevantPrevious = currentHistory.filter(h => {
    if (record.topicId && h.topicId) {
      return h.topicId === record.topicId;
    }
    if (record.examType && h.examType) {
      return h.examType === record.examType;
    }
    return false;
  });

  const attemptNumber = relevantPrevious.length + 1;
  const previousAttemptPercentage = relevantPrevious.length > 0 
    ? relevantPrevious[relevantPrevious.length - 1].percentage 
    : undefined;
  
  const previousBestPercentage = relevantPrevious.length > 0
    ? Math.max(...relevantPrevious.map(h => h.percentage))
    : undefined;

  // Keep last 150 attempts to avoid quota issues
  const updatedHistory = [newRecord, ...currentHistory].slice(0, 150);
  safeSetItem(ATTEMPT_HISTORY_KEY, JSON.stringify(updatedHistory));

  return {
    history: updatedHistory,
    attemptNumber,
    previousBestPercentage,
    previousAttemptPercentage
  };
}
