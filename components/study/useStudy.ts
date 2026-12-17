import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { loadMistakes, loadSettings, loadSlots, studyVersion, subscribeStudy } from '../../services/study/store';
import { listCourses } from '../../services/study/courses';
import { getGame } from '../../services/study/gamification';
import { analyzePatterns } from '../../services/study/mistakes';
import { isDue } from '../../services/study/srs';
import type { SyncEngine, SyncStatus } from '../../services/sync/syncEngine';

/** Everything the study screens show, re-read whenever the study store changes. */
export function useStudy(examType?: string) {
  const version = useSyncExternalStore(subscribeStudy, studyVersion, studyVersion);
  return useMemo(() => {
    const now = Date.now();
    const norm = (s?: string) => (s || '').trim().toLowerCase();
    // Archived mistakes belong to a deleted course: they stay out of every view.
    const allMistakes = Object.values(loadMistakes()).filter(m => !m.deleted && !m.archived);
    const mistakes = examType ? allMistakes.filter(m => norm(m.examType) === norm(examType)) : allMistakes;
    const learning = mistakes.filter(m => m.status === 'learning');
    return {
      version,
      mistakes,
      learning,
      mastered: mistakes.filter(m => m.status === 'mastered'),
      due: learning.filter(m => isDue(m.srs, now)),
      patterns: analyzePatterns(mistakes, now),
      slots: Object.values(loadSlots()).filter(s => !s.deleted).sort((a, b) => a.time.localeCompare(b.time)),
      game: getGame(),
      settings: loadSettings(),
      courses: listCourses(),
    };
  }, [version, examType]);
}

export function useSyncStatus(engine: SyncEngine | null): SyncStatus | null {
  const [status, setStatus] = useState<SyncStatus | null>(engine?.getStatus() ?? null);
  useEffect(() => (engine ? engine.subscribe(setStatus) : undefined), [engine]);
  return status;
}
