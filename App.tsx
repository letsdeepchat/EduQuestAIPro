import React, { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { lazyView, whenIdle } from './lib/lazyView';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import SetupScreen, { type SetupExtras } from './components/SetupScreen';
import { readAttachments } from './services/lens';
import { requestExamExit } from './services/examExit';
import { getPaper, latestPaper, onCachedPaperChange, paperKey, papersOfTopic, practicePapers, type CachedPaper } from './services/paperCache';
import { PaperChoiceSheet } from './components/exam/PaperChoiceSheet';
import { Settings as SettingsIcon } from 'lucide-react';
import { ResearchSyllabusView } from './components/syllabus/ResearchSyllabusView';
import { cacheSyllabus, getCachedSyllabus, mergeSyllabusDetails } from './services/syllabus';
import { CORE_UNVERIFIED_KEY } from './components/aicore/coreKeys';
import { listPaperSummaries, getLocalPaper, saveLocalPaper, deleteLocalPaper, makeLocalPaper, summarize, type PaperSummary, type HistoryPaper } from './services/localHistory';
import { findWeakConcepts } from './services/weakAreas';
import { LoadingSkeleton } from './components/ui/LoadingSkeleton';
import { Topic, Question, ReviewData, UserPreferences, SyllabusData, AIConfig, AIKeyEntry, TopicProgress } from './types';
import { AIFailoverError, clearCooldowns, sanitizeAIConfig, loadAIPriority, fetchDynamicSyllabus, fetchQuickSyllabus, formatError, hasAnyStoredKey, NO_KEYS_MESSAGE, OPENROUTER_FREE_MODELS, OPENROUTER_FREE_ROUTER } from './services/aiService';
import {
  loadTopicProgressFromStorage,
  saveTopicProgressToStorage,
  recordQuizAttempt,
  safeGetItem,
  safeSetItem,
  safeRemoveItem,
  loadAttemptHistoryFromStorage
} from './services/storageService';
import {
  signInWithGoogle,
  signOutUser,
  syncUserProfile,
  saveExamPaperToHistory,
  loadUserExamHistory,
  deleteExamPaper,
  UserProfile,
  StoredExamPaper
} from './firebase';
import { isNativeApp, setBackButtonHandler } from './lib/native';
import { StudyHub, type StudyTab } from './components/study/StudyHub';
import { activateCourse, deleteCourse, editCourse, listCourses, sameExam, type Course, type CourseInput } from './services/study/courses';
import { loadCourses } from './services/study/store';
import { handleOverlayBack } from './services/backStack';
import type { SettingsPage } from './components/settings/SettingsHub';
import { HomeModules } from './components/study/HomeModules';
import { BottomNav, type NavTab } from './components/BottomNav';
import { WelcomeScreen, isOnboarded, markOnboarded } from './components/WelcomeScreen';
import { StreakChip } from './components/study/StreakCard';
import { RewardBanner, type SessionSummary } from './components/study/RewardBanner';
import { useStudy, useSyncStatus } from './components/study/useStudy';
import { logPaperMistakes, gradeRevision } from './services/study/mistakes';
import { recordSession } from './services/study/gamification';
import { loadSettings, loadSlots, markDirty, subscribeStudy } from './services/study/store';
import { matchScheduledSlot, type StudySlot } from './services/study/timetable';
import { completeScheduledTask } from './services/study/tasks';
import { readKeysRaw } from './services/storage/keyVault';
import { loadCustomContext, saveCustomContext } from './services/customContext';
import { BUFFER_SETS, keepPapersReady, pickSession, readySets } from './services/paperPrep';
import { practiceOrder, recordTopicResult, slotQueue, syllabusProgress, upgradeProgress, openTopics } from './services/study/progression';
import { onAlarmAction, syncAlarms, type AlarmAction } from './services/study/alarms';
import { initSync, LAST_PREFS_KEY, noteCachedPaper, type SyncEngine } from './services/sync/syncEngine';
import type { SyncedPrefs } from './services/sync/types';

// Screens other than Home load on demand (each is preloaded once Home is drawn).
const Quiz = lazyView(() => import('./components/Quiz'));
const ResultScreen = lazyView(() => import('./components/ResultScreen'));
const ReviewScreen = lazyView(() => import('./components/ReviewScreen'));
const InterviewSession = lazyView(() => import('./components/InterviewSession'));
const ModelSelector = lazyView(() => import('./components/ModelSelector'));
const ExamHistoryAnalytics = lazyView(() => import('./components/ExamHistoryAnalytics').then(m => ({ default: m.ExamHistoryAnalytics })));
const LensView = lazyView(() => import('./components/lens/LensView').then(m => ({ default: m.LensView })));
const SettingsHub = lazyView(() => import('./components/settings/SettingsHub').then(m => ({ default: m.SettingsHub })));
const TimetablePanel = lazyView(() => import('./components/study/TimetablePanel').then(m => ({ default: m.TimetablePanel })));
const RevisionSession = lazyView(() => import('./components/study/RevisionSession').then(m => ({ default: m.RevisionSession })));
const LAZY_VIEWS = [Quiz, LensView, ResultScreen, ReviewScreen, RevisionSession, TimetablePanel, ExamHistoryAnalytics, SettingsHub, ModelSelector, InterviewSession];

/** Shown for the moment a screen's code is still loading (rare: they are preloaded). */
const ViewLoading = () => (
  <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-label="Loading">
    <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-[#E5E2DC] border-t-[#C96442]" />
  </div>
);

enum View {
  MODEL_SELECT,
  SETUP,
  LOADING,
  DASHBOARD,
  QUIZ,
  RESULT,
  REVIEW,
  INTERVIEW,
  HISTORY,
  STUDY,
  REVISION,
  SETTINGS,
  TIMETABLE,
  LENS
}

/** The keys saved in AI Core, read straight from storage. */
const readSavedKeys = (): AIKeyEntry[] => {
  try {
    return Object.entries(JSON.parse(readKeysRaw() || '{}'))
      .filter(([, key]) => typeof key === 'string' && key)
      .map(([provider, key]) => ({ provider: provider as any, key: key as string, status: 'active' as const, usageCount: 0 }));
  } catch { return []; }
};

/** Attached material used for a custom exam (about 3,000 words). */
/** Starts the notice of a failed refresh, which the next successful one takes away. */
const REFRESH_FAILED = "Refresh didn't work";
const MAX_CUSTOM_CONTEXT = 12000;

const readLastPrefs = (): SyncedPrefs | null => {
  try { return JSON.parse(safeGetItem(LAST_PREFS_KEY) || 'null'); } catch { return null; }
};

/** Saved topic progress; older records get their topic name and exam from the attempt history. */
const readTopicProgress = () => {
  const { progress, error } = loadTopicProgressFromStorage();
  return { progress: upgradeProgress(progress, loadAttemptHistoryFromStorage()), error };
};

/** The syllabus kept on this device for an exam setup, if any. */
const savedSyllabus = (p: SyncedPrefs | null): SyllabusData | null =>
  (p?.examType && getCachedSyllabus({ ...DEFAULT_PREFS, ...p, customContext: loadCustomContext(p.examType) || undefined }, { allowStale: true })?.data) || null;

const DEFAULT_AI_CONFIG: AIConfig = { provider: 'google', model: 'gemini-3-flash-preview' };
const DEFAULT_PREFS: UserPreferences = { language: 'English', className: '', examType: 'General' };

// Add global type for window.aistudio
declare global {
  interface Window {
    aistudio: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

/**
 * Version 1.0.0 of the Android app saved Gemini 3.1 Pro as the default model,
 * which has no free tier. Move those saved configs to Gemini 3 Flash once,
 * before any screen reads them. A later deliberate Pro choice is kept.
 */
const migrateSavedAIConfig = () => {
  try {
    const raw = localStorage.getItem('edu_quest_config_rev') === '2' ? null : localStorage.getItem('edu_quest_ai_config');
    if (raw) {
      const config = JSON.parse(raw);
      if (config?.provider === 'google' && (config.model === 'gemini-3.1-pro-preview' || config.model === 'gemini-2.5-flash-latest')) {
        config.model = 'gemini-3-flash-preview';
        localStorage.setItem('edu_quest_ai_config', JSON.stringify(config));
      }
    }
    localStorage.setItem('edu_quest_config_rev', '2');
  } catch { /* storage unavailable */ }
  // 1.0.10: strict provider order (OpenRouter free with Nemotron first, Gemini,
  // then the paid backups). Older saved orders started with Gemini; they are
  // reset once so the new order applies. The student can reorder again.
  try {
    if (localStorage.getItem('edu_quest_order_rev') === '3') return;
    localStorage.removeItem('edu_quest_ai_priority');
    const raw = localStorage.getItem('edu_quest_ai_config');
    const config = raw ? JSON.parse(raw) : null;
    if (config?.provider === 'openrouter' && config.model === OPENROUTER_FREE_ROUTER) {
      localStorage.setItem('edu_quest_ai_config', JSON.stringify({ ...config, model: OPENROUTER_FREE_MODELS[0] }));
    }
    localStorage.setItem('edu_quest_order_rev', '3');
  } catch { /* storage unavailable */ }
};
migrateSavedAIConfig();

const App: React.FC = () => {
  const [currentView, setCurrentView] = useState<View>(View.SETUP);
  const [aiConfig, setAiConfig] = useState<AIConfig | null>(DEFAULT_AI_CONFIG);
  const [apiKeys, setApiKeys] = useState<AIKeyEntry[]>([]);
  const [ignoreSystemKeys, setIgnoreSystemKeys] = useState(false);
  // False while the only keys are ones no provider could check (offline at setup).
  const [coreVerified, setCoreVerified] = useState(() => safeGetItem(CORE_UNVERIFIED_KEY) !== 'true');
  const markCoreVerified = () => {
    setCoreVerified(true);
    try { localStorage.removeItem(CORE_UNVERIFIED_KEY); } catch { /* storage blocked */ }
  };
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [syllabus, setSyllabus] = useState<SyllabusData | null>(null);
  const [researchedAt, setResearchedAt] = useState<number | undefined>();
  const [detailsPending, setDetailsPending] = useState(false);
  const researchRequest = useRef(0);
  const [selectedTopic, setSelectedTopic] = useState<Topic | undefined>();
  const [isMockTest, setIsMockTest] = useState(false);
  const [lastResult, setLastResult] = useState<{ score: number; total: number } | null>(null);
  const [reviewData, setReviewData] = useState<ReviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [topicProgress, setTopicProgress] = useState<TopicProgress[]>([]);
  const [isStorageLoading, setIsStorageLoading] = useState(true);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  /** Progress while attached syllabus files are read (custom exam). */
  const [fileProgress, setFileProgress] = useState<string | null>(null);
  /** Lens handles the back button itself first (close the camera, leave a result). */
  const lensBack = useRef<(() => boolean) | null>(null);
  /** The screen a review was opened from: back returns there. */
  const [reviewFrom, setReviewFrom] = useState<View>(View.RESULT);
  /** Bumped to show the top of the screen (a notice there) without changing screens. */
  const [topRev, setTopRev] = useState(0);

  // Firebase Auth & Cloud Exam History State
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [examHistory, setExamHistory] = useState<StoredExamPaper[]>([]);
  // Every attempted paper, saved on this device (local-first, no sign-in needed).
  // Light records only (no questions): Home and History never read whole papers.
  const [localPapers, setLocalPapers] = useState<PaperSummary[]>([]);
  useEffect(() => { listPaperSummaries().then(setLocalPapers).catch(() => {}); }, []);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);

  // Study plan: timetable, mistakes/revision, streaks, cloud backup.
  const [studyTab, setStudyTab] = useState<StudyTab>('today');
  const [settingsPage, setSettingsPage] = useState<SettingsPage>('hub');
  const [onboarded, setOnboarded] = useState<boolean>(isOnboarded);
  const [revisionKind, setRevisionKind] = useState<'daily' | 'weekly'>('daily');
  const [isRevision, setIsRevision] = useState(false);
  const [sessionSummary, setSessionSummary] = useState<SessionSummary | null>(null);
  const [lastPrefs, setLastPrefs] = useState<SyncedPrefs | null>(readLastPrefs);
  const sessionStart = useRef<{ at: number; scheduled: boolean; slot?: StudySlot }>({ at: Date.now(), scheduled: false });
  // The timetable slot the next session was started from (Start button or reminder).
  const chosenSlot = useRef<StudySlot | null>(null);
  const [pendingSlot, setPendingSlot] = useState<StudySlot | null>(null);
  const [syncEngine, setSyncEngine] = useState<SyncEngine | null>(null);
  const syncStatus = useSyncStatus(syncEngine);
  // The active course is the exam set up last: the Study Plan, revision and the due badge follow it.
  const activeExam = prefs?.examType || lastPrefs?.examType || undefined;
  const study = useStudy(activeExam);
  // Once the first screen is drawn and the phone is idle: fetch the other
  // screens' code and the AI SDK in use, so opening them later is instant.
  // Screens and the AI SDK load when the phone is idle, one at a time (most
  // likely first), so a slow phone is never busy parsing all of them at once.
  useEffect(() => {
    let cancel = () => {};
    const queue: (() => Promise<unknown>)[] = [
      () => import('./services/sdk').then(m => m.preloadSdk(aiConfig?.provider || 'openrouter')),
      ...LAZY_VIEWS.map(v => () => v.preload()),
    ];
    const next = () => {
      const job = queue.shift();
      if (job) cancel = whenIdle(() => { job().catch(() => {}).finally(next); }, 4000);
    };
    cancel = whenIdle(next, 2500);
    return () => { queue.length = 0; cancel(); };
  }, []);

  // Courses started before 1.0.19: the exam set up last becomes the first course.
  useEffect(() => {
    if (lastPrefs?.examType && Object.keys(loadCourses()).length === 0) activateCourse(lastPrefs);
  }, [lastPrefs]);

  /** Counts account switches, so AI Core never keeps the last student's keys on screen. */
  const [studentRev, setStudentRev] = useState(0);
  /** A different account signed in and the last student's data was cleared: start as on a first launch. */
  const startAsNewStudent = () => {
    researchRequest.current++; // a syllabus still being researched is dropped
    setApiKeys([]);
    setAiConfig(DEFAULT_AI_CONFIG);
    setCoreVerified(true);
    setPrefs(null);
    setSyllabus(null);
    setResearchedAt(undefined);
    setDetailsPending(false);
    setFileProgress(null);
    setSelectedTopic(undefined);
    setError(null);
    setStudentRev(n => n + 1);
    setStorageNotice("You're signed in with a different account, so the last student's AI keys, attached notes and Lens session were cleared from this phone. Add your own AI key to continue.");
    setCurrentView(View.MODEL_SELECT);
  };

  // Cloud sync: after sign-in or a restore, reload what came back.
  useEffect(() => {
    let alive = true;
    // Sign-in is ready from the first screen, as in 1.0.19.
    initSync(change => {
      if (change?.switched) startAsNewStudent();
      listPaperSummaries().then(setLocalPapers).catch(() => {});
      setTopicProgress(readTopicProgress().progress);
      setLastPrefs(readLastPrefs());
      if (change?.syllabuses) onCourseRestored.current();
    }).then(e => { if (alive) setSyncEngine(e); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  /** A sign-in brought the student's course back: on a phone with nothing set up yet it opens at once, with no AI request. */
  const onCourseRestored = useRef<() => void>(() => {});
  onCourseRestored.current = () => {
    const restored = readLastPrefs();
    const keyless = !hasAnyStoredKey(apiKeys, ignoreSystemKeys);
    const nothingOpen = !syllabus && ((currentView === View.MODEL_SELECT && keyless) || (currentView === View.SETUP && !lastPrefs));
    if (!restored || !nothingOpen || !savedSyllabus(restored)) return;
    handleSetupComplete({ ...DEFAULT_PREFS, ...restored }, { restored: true });
    if (keyless) setStorageNotice('Your syllabus, progress and saved papers are back. Add your AI key in Settings to write new papers.');
  };

  // Any change to the study data: re-arm the alarms and schedule a batched push.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const apply = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        syncAlarms(Object.values(loadSlots()), loadSettings().snoozeMinutes).catch(err => console.warn('Alarm sync failed', err));
      }, 400);
    };
    apply(); // also re-arms after an update or a storage clear + restore
    const unsub = subscribeStudy(() => { apply(); syncEngineRef.current?.schedulePush(); });
    return () => { unsub(); if (timer) clearTimeout(timer); };
  }, []);
  const syncEngineRef = useRef<SyncEngine | null>(null);
  useEffect(() => { syncEngineRef.current = syncEngine; }, [syncEngine]);
  // Practice and mock papers go into the backup when they are written or
  // submitted; answers given during a test go with the next copy.
  useEffect(() => onCachedPaperChange(c => {
    noteCachedPaper(c);
    if (!c.paper?.progress) syncEngineRef.current?.schedulePush();
  }), []);

  // Signed-in state comes from the sync engine (services/sync). The old web-only
  // profile listener (a Firestore read and write on every start, plus a query of
  // up to 100 papers) is gone: history and profile are synced as one document.

  const loadExamHistory = async (uid: string) => {
    setIsHistoryLoading(true);
    try {
      const history = await loadUserExamHistory(uid);
      setExamHistory(history);
    } catch (e) {
      console.error("Error loading exam history:", e);
    } finally {
      setIsHistoryLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isNativeApp()) {
      // Firebase popup sign-in is blocked inside the Android WebView. Progress,
      // attempt history and analytics are stored on-device, so the app is fully
      // usable without an account.
      throw new Error('Cloud sign-in is only available on the web version for now. Your progress is saved on this device.');
    }
    try {
      const profile = await signInWithGoogle();
      if (profile) {
        setCurrentUser(profile);
        await loadExamHistory(profile.uid);
      }
    } catch (err: any) {
      console.error("Google Sign-In Error:", err);
      throw err;
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      setCurrentUser(null);
      setExamHistory([]);
    } catch (err) {
      console.error("Sign-Out Error:", err);
    }
  };

  const checkAndSelectKey = async () => {
    try {
      if (!window.aistudio?.hasSelectedApiKey || !window.aistudio?.openSelectKey) {
        console.warn("AI Studio key selection methods not available in this environment.");
        return true;
      }
      const hasKey = await window.aistudio.hasSelectedApiKey();
      if (!hasKey) {
        await window.aistudio.openSelectKey();
      }
      return true;
    } catch (e) {
      console.error("Key selection error:", e);
      return false;
    }
  };

  const handleModelSelect = (config: AIConfig, allKeys: AIKeyEntry[], verified = true) => {
    setError(null);
    setCoreVerified(verified);
    setAiConfig(sanitizeAIConfig(config));
    setApiKeys(allKeys);
    const savedIgnore = safeGetItem('edu_quest_ignore_system_keys');
    if (savedIgnore) {
      setIgnoreSystemKeys(savedIgnore === 'true');
    }
    setCurrentView(View.SETUP);
  };

  const handleSetupComplete = async (userPrefs: UserPreferences, options: { refresh?: boolean; stay?: boolean; restored?: boolean } & SetupExtras = {}) => {
    setError(null);
    if (userPrefs.examType?.trim()) activateCourse(userPrefs);
    const requestId = ++researchRequest.current;
    // Refresh: what is on screen now comes back if the new research fails.
    const before = options.refresh && syllabus ? { syllabus, researchedAt } : null;
    // Custom exam material: read newly attached files, or reuse what was read before for this exam.
    let customContext = userPrefs.customContext;
    if (customContext === undefined && userPrefs.examType && !options.attachments?.length) {
      customContext = loadCustomContext(userPrefs.examType) || undefined;
    }
    const finalPrefs: UserPreferences = {
      ...userPrefs,
      customContext,
      aiConfig: aiConfig || undefined,
      apiKeys: apiKeys.length > 0 ? apiKeys : undefined,
      ignoreSystemKeys,
      aiPriority: loadAIPriority(),
    };
    setPrefs(finalPrefs);
    const synced: SyncedPrefs = { language: userPrefs.language, className: userPrefs.className, examType: userPrefs.examType, subject: userPrefs.subject, state: userPrefs.state };
    if (JSON.stringify(synced) !== JSON.stringify(readLastPrefs())) {
      safeSetItem(LAST_PREFS_KEY, JSON.stringify(synced));
      setLastPrefs(synced);
      markDirty('state');
      syncEngine?.schedulePush();
    }

    // If using Google, ensure API Key is selected
    const isProModel = aiConfig?.model?.toLowerCase()?.includes('pro');
    if (aiConfig?.provider === 'google' && isProModel) {
      const keyReady = await checkAndSelectKey();
      if (!keyReady) {
        setError("API Key selection is required for Pro models.");
        setCurrentView(View.SETUP);
        return;
      }
    }

    if (options.attachments?.length) {
      setSyllabus(null);
      setCurrentView(View.LOADING);
      setFileProgress('Reading your files…');
      try {
        const read = await readAttachments(finalPrefs, options.attachments, { onProgress: p => setFileProgress(p.message), maxChars: MAX_CUSTOM_CONTEXT });
        if (requestId !== researchRequest.current) return;
        if (!read.text.trim()) {
          setFileProgress(null);
          setError(`Nothing readable was found in your files.\n${read.warnings.join('\n') || 'Try clearer photos or a PDF/Word file.'}\nYou can also type your exam name or syllabus instead.`);
          setCurrentView(View.SETUP);
          return;
        }
        finalPrefs.customContext = read.text;
        saveCustomContext(finalPrefs.examType, read.text);
        if (read.warnings.length) setStorageNotice(read.warnings.join(' · '));
      } catch (err: any) {
        if (requestId !== researchRequest.current) return;
        setFileProgress(null);
        setError(formatError(err));
        setCurrentView(hasAnyStoredKey(apiKeys, ignoreSystemKeys) ? View.SETUP : View.MODEL_SELECT);
        return;
      }
      setFileProgress(null);
      setPrefs({ ...finalPrefs });
    } else if (userPrefs.customContext === '' && userPrefs.examType) {
      saveCustomContext(userPrefs.examType, ''); // the student cleared the files
    }

    // The detailed research (official cutoffs, ranks, study plan, sources) runs
    // in the background and is merged into the syllabus already on screen.
    const addDetails = (base: SyllabusData) => {
      setDetailsPending(true);
      fetchDynamicSyllabus(finalPrefs)
        .then(full => {
          if (requestId !== researchRequest.current) return;
          const merged = mergeSyllabusDetails(base, full);
          cacheSyllabus(finalPrefs, merged);
          setSyllabus(merged);
        })
        .catch(err => console.warn('Detailed syllabus research skipped:', formatError(err)))
        .finally(() => { if (requestId === researchRequest.current) setDetailsPending(false); });
    };

    // Same exam researched before: show it at once (Refresh researches again).
    // One older than 7 days still opens at once and is researched again in the background.
    const cached = options.refresh ? null : getCachedSyllabus(finalPrefs, { allowStale: true });
    if (cached) {
      setSyllabus(cached.data);
      setResearchedAt(cached.at);
      setDetailsPending(false);
      // Switching course in the Study Plan stays there when its syllabus is saved.
      if (!options.stay) setCurrentView(View.DASHBOARD);
      // One that just came back from the backup spends no AI requests.
      if (!options.restored && (!cached.data.detailed || cached.stale)) addDetails(cached.data);
      return;
    }

    setSyllabus(null);
    setDetailsPending(false);
    setCurrentView(View.LOADING);
    try {
      // The core syllabus first, in seconds; if no model manages that, the full research.
      let data: SyllabusData;
      let quick = true;
      try {
        data = await fetchQuickSyllabus(finalPrefs);
      } catch (quickErr) {
        if (requestId !== researchRequest.current) return;
        // Every model was too slow for the short request: the long one would only add to the wait.
        if (quickErr instanceof AIFailoverError && quickErr.attempts.length > 0 && quickErr.attempts.every(a => a.status === 504)) throw quickErr;
        console.warn('Quick syllabus failed, running the full research:', formatError(quickErr));
        data = await fetchDynamicSyllabus(finalPrefs, { waiting: true });
        quick = false;
      }
      if (requestId !== researchRequest.current) return;
      cacheSyllabus(finalPrefs, quick ? data : { ...data, detailed: true });
      setSyllabus(data);
      setResearchedAt(Date.now());
      setStorageNotice(n => (n?.startsWith(REFRESH_FAILED) ? null : n));
      markCoreVerified(); // a provider answered, so the key works
      setCurrentView(View.DASHBOARD);
      if (quick) addDetails(data);
    } catch (err: any) {
      if (requestId !== researchRequest.current) return;
      console.error("Research failed:", err);
      const errorMessage = formatError(err);

      if (before) {
        setSyllabus(before.syllabus);
        setResearchedAt(before.researchedAt);
        setStorageNotice(`${REFRESH_FAILED}, so your saved syllabus is still shown. ${errorMessage.replace('Tap Retry', 'Tap Refresh')}`);
        setTopRev(n => n + 1);
        setCurrentView(View.DASHBOARD);
        return;
      }

      if (err.message?.includes("entity was not found") || err.message?.includes("API key")) {
        if (window.aistudio?.openSelectKey) {
          await window.aistudio.openSelectKey();
        }
      }

      setError(errorMessage);
      // Only send the student to AI Core when there is no key at all; any other
      // failure is shown on the dashboard so they can retry or add a backup key.
      const noKeys = err?.message === NO_KEYS_MESSAGE || !hasAnyStoredKey(apiKeys, ignoreSystemKeys);
      setCurrentView(noKeys ? View.MODEL_SELECT : View.SETUP);
    }
  };

  /** Marks when a session starts and whether it is one of the timetable's (for on-time rewards). */
  const beginSession = (fromReminder = false) => {
    const at = Date.now();
    const matched = matchScheduledSlot(Object.values(loadSlots()), at);
    sessionStart.current = { at, scheduled: fromReminder || !!matched, slot: chosenSlot.current || matched };
    chosenSlot.current = null;
    setSessionSummary(null);
  };

  // A paper saved on this device for the same exam (and topic): offered before any AI call.
  const [quizCached, setQuizCached] = useState<CachedPaper | null>(null);
  const [paperChoice, setPaperChoice] = useState<{ paper: CachedPaper; retake?: boolean; open: (p: CachedPaper | null) => void } | null>(null);
  const lastPaperId = useRef<string | null>(null);
  const onPaperId = useCallback((id: string) => { lastPaperId.current = id; }, []);
  const [quizRun, setQuizRun] = useState(0);

  const offerSaved = async (topic: Topic | undefined, open: (p: CachedPaper | null) => void) => {
    const base = prefs || (lastPrefs ? { ...DEFAULT_PREFS, ...lastPrefs } : null);
    let saved: CachedPaper | null = null;
    let ready: CachedPaper | null = null;
    if (base && topic) {
      const own = papersOfTopic(await practicePapers(base).catch(() => []), topic);
      saved = own.saved;
      ready = own.ready[0] || null;
    } else if (base) {
      saved = await latestPaper(paperKey(base, 'mock')).catch(() => null);
    }
    // A paper written ahead opens straight away; one the student left half-way is offered first.
    if (saved && (!ready || saved.progress)) setPaperChoice({ paper: saved, open: p => open(p || ready) });
    else open(ready);
  };

  const startPracticeWith = (topic: Topic, fromReminder: boolean, cached: CachedPaper | null) => {
    beginSession(fromReminder);
    setIsRevision(false);
    setSelectedTopic(topic);
    setIsMockTest(false);
    setQuizCached(cached);
    setQuizRun(r => r + 1);
    setCurrentView(View.QUIZ);
  };

  const startMockWith = (fromReminder: boolean, cached: CachedPaper | null) => {
    beginSession(fromReminder);
    setIsRevision(false);
    setSelectedTopic(undefined);
    setIsMockTest(true);
    setQuizCached(cached);
    setQuizRun(r => r + 1);
    setCurrentView(View.QUIZ);
  };

  const handleStartPractice = (topic: Topic, fromReminder = false) =>
    offerSaved(topic, cached => startPracticeWith(topic, fromReminder, cached));

  const handleStartMock = (fromReminder = false) =>
    offerSaved(undefined, cached => startMockWith(fromReminder, cached));

  /** Opens the first of these topics with its half-done or ready paper: no choice to make, no wait. */
  const picking = useRef(false);
  const startNextOf = async (queue: Topic[], fromReminder: boolean) => {
    if (picking.current || !prefs || !queue.length) return; // a double tap opens one paper
    picking.current = true;
    try {
      const { topic, paper } = await pickSession(prefs, queue, topicProgress).catch(() => ({ topic: queue[0], paper: null }));
      startPracticeWith(topic, fromReminder, paper);
    } finally {
      picking.current = false;
    }
  };

  /** A finished paper from this device, when no AI model answers. */
  const openSavedPaper = useCallback((paper: CachedPaper) => {
    if (paper.mode === 'mock') { startMockWith(false, paper); return; }
    const id = paper.key.split('|').pop() || '';
    const topics = (syllabus?.sections || []).flatMap(s => s.topics || []);
    const section = paper.sections[0]?.name || '';
    startPracticeWith(topics.find(t => t.id.toLowerCase() === id) || { id, name: paper.title, description: '', section }, false, paper);
  }, [syllabus]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Result screen "Try again": the same questions (no AI), or a new paper. */
  const handleRetake = async () => {
    const saved = lastPaperId.current ? await getPaper(lastPaperId.current).catch(() => null) : null;
    const open = (p: CachedPaper | null) => (isMockTest ? startMockWith(false, p) : selectedTopic ? startPracticeWith(selectedTopic, false, p) : startMockWith(false, p));
    if (saved && saved.questions.length) setPaperChoice({ paper: { ...saved, progress: undefined }, retake: true, open });
    else open(null);
  };

  const handleStartRevision = (kind: 'daily' | 'weekly', fromReminder = false) => {
    beginSession(fromReminder);
    setRevisionKind(kind);
    setIsRevision(true);
    setIsMockTest(false);
    setSelectedTopic(undefined);
    setCurrentView(View.REVISION);
  };

  // ---- Study Plan courses: switch, add, edit, delete
  const coursePrefs = (c: CourseInput): UserPreferences => ({ ...DEFAULT_PREFS, language: c.language || 'English', className: c.className || '', examType: c.examType, subject: c.subject, state: c.state });
  const switchCourse = (c: CourseInput) => { handleSetupComplete(coursePrefs(c), { stay: true }); };
  const courseActions = {
    courses: study.courses,
    activeExam,
    onSwitch: (c: Course) => switchCourse(c),
    onAdd: (input: CourseInput) => switchCourse(input),
    onEdit: (c: Course, input: CourseInput) => {
      const next = editCourse(c.id, input);
      if (sameExam(c.examType, activeExam)) switchCourse(next);
    },
    onDelete: (c: Course) => {
      deleteCourse(c.id);
      saveCustomContext(c.examType, '');
      if (!sameExam(c.examType, activeExam)) return;
      const next = listCourses()[0];
      if (next) { switchCourse(next); return; }
      // The last course is gone: nothing is active until a new one is added.
      safeRemoveItem(LAST_PREFS_KEY);
      setLastPrefs(null);
      setPrefs(null);
      setSyllabus(null);
      markDirty('state');
      syncEngine?.schedulePush();
    },
  };

  const openStudy = (tab: StudyTab | 'timetable' | 'account' = 'today') => {
    if (tab === 'timetable') { setCurrentView(View.TIMETABLE); return; }
    if (tab === 'account') { openSettings('account'); return; }
    setStudyTab(tab);
    setCurrentView(View.STUDY);
  };

  const openSettings = (page: SettingsPage = 'hub') => {
    setSettingsPage(page);
    setCurrentView(View.SETTINGS);
  };

  const navTab: NavTab | null =
    currentView === View.STUDY ? 'plan'
    : currentView === View.TIMETABLE ? 'timetable'
    : currentView === View.HISTORY ? 'history'
    : currentView === View.LENS ? 'lens'
    : currentView === View.SETUP || currentView === View.DASHBOARD || currentView === View.LOADING || currentView === View.INTERVIEW ? 'home'
    : null;

  const selectTab = (tab: NavTab) => {
    if (tab === 'home') handleGoHome();
    else if (tab === 'plan') openStudy('today');
    else if (tab === 'timetable') setCurrentView(View.TIMETABLE);
    else if (tab === 'history') setCurrentView(View.HISTORY);
    else setCurrentView(View.LENS);
  };

  /** Starts a timetable slot's session: revision needs nothing; practice and mock need the syllabus. */
  const startSlot = (slot: StudySlot, fromReminder = false) => {
    chosenSlot.current = slot;
    if (slot.mode === 'revision') { handleStartRevision('daily', fromReminder); return; }
    if (!syllabus || !prefs) {
      const base = prefs || (lastPrefs ? { ...DEFAULT_PREFS, ...lastPrefs } : null);
      if (base) {
        setPendingSlot({ ...slot, enabled: fromReminder });
        handleSetupComplete(base);
      } else {
        openStudy('timetable');
      }
      return;
    }
    if (slot.mode === 'mock') { handleStartMock(fromReminder); return; }
    startNextOf(slotQueue(slot, syllabus, topicProgress, prefs.examType), fromReminder);
  };

  // A slot waiting for the syllabus (opened from a reminder on a cold start).
  useEffect(() => {
    if (pendingSlot && syllabus && prefs && currentView === View.DASHBOARD) {
      const slot = pendingSlot;
      setPendingSlot(null);
      startSlot(slot, slot.enabled);
    }
  }, [pendingSlot, syllabus, prefs, currentView]);

  // Reminder notification tapped (Start practice): jump straight into the session.
  const alarmRef = useRef<(a: AlarmAction) => void>(() => {});
  alarmRef.current = (a: AlarmAction) => {
    if (currentView === View.QUIZ || currentView === View.REVISION) return; // never interrupt a running test
    const slot = loadSlots()[a.slotId];
    if (!slot || slot.deleted) { openStudy('today'); return; }
    if (a.action === 'open') { openStudy('today'); return; }
    startSlot(slot, true);
  };
  useEffect(() => onAlarmAction(a => alarmRef.current(a)), []);

  // Safe topic progress and config hydration
  useEffect(() => {
    setIsStorageLoading(true);
    try {
      const { progress, error: storageErr } = readTopicProgress();
      setTopicProgress(progress);
      if (storageErr) {
        setStorageNotice(storageErr);
      }

      const savedIgnore = safeGetItem('edu_quest_ignore_system_keys');
      if (savedIgnore) {
        setIgnoreSystemKeys(savedIgnore === 'true');
      }

      const savedConfig = safeGetItem('edu_quest_ai_config');
      const savedKeys = readKeysRaw();

      // First launch (e.g. fresh Android install, which ships with no keys):
      // send the student to the AI Core screen with the free-key guide instead
      // of letting the first syllabus request fail with an auth error.
      let savedKeyEntries: AIKeyEntry[] = [];
      try {
        savedKeyEntries = Object.entries(JSON.parse(savedKeys || '{}'))
          .filter(([, key]) => typeof key === 'string' && key)
          .map(([provider, key]) => ({ provider: provider as any, key: key as string, status: 'active' as const, usageCount: 0 }));
      } catch { /* ignore malformed storage */ }
      // A course that is already on the phone (restored from the backup) can be used without one.
      if (!hasAnyStoredKey(savedKeyEntries, savedIgnore === 'true') && !savedSyllabus(readLastPrefs())) {
        setCurrentView(View.MODEL_SELECT);
      }

      if (savedConfig) {
        try {
          const config: AIConfig = sanitizeAIConfig(JSON.parse(savedConfig));

          if (config.model === 'gemini-2.5-flash-latest') {
            config.model = 'gemini-3-flash-preview';
            safeSetItem('edu_quest_ai_config', JSON.stringify(config));
          }

          setAiConfig(config);

          if (savedKeyEntries.length > 0) {
            setApiKeys(savedKeyEntries);
          }
        } catch (e) {
          console.error("Failed to parse saved AI config", e);
        }
      }
    } finally {
      setIsStorageLoading(false);
    }
  }, []);

  const handleQuizComplete = async (
    score: number,
    questions: Question[],
    userAnswers: (number | null)[],
    totalOverride?: number,
    timeSpentSeconds?: number,
    marked?: string[],
    seen?: string[]
  ) => {
    const total = totalOverride || questions.length;
    const percentage = Math.round((score / total) * 100);

    // Save the whole paper on the device: questions, solutions, answers, marked ones.
    const localPaper = makeLocalPaper({
      examType: prefs?.examType || 'General',
      className: prefs?.className,
      language: prefs?.language,
      subject: selectedTopic?.section || prefs?.subject,
      section: selectedTopic?.section,
      topicId: selectedTopic?.id,
      topicName: selectedTopic?.name || (isMockTest ? `${prefs?.examType} Mock Test` : undefined),
      mode: isMockTest ? 'mock' : 'practice',
      score,
      total,
      timeSpentSeconds,
      questions,
      userAnswers,
      marked,
      seen,
    });
    setLocalPapers(prev => [summarize(localPaper), ...prev]);
    saveLocalPaper(localPaper).catch(() => {});

    // Mistake Repository + streak/badges, then one batched cloud push.
    const logged = logPaperMistakes(localPaper);
    const answered = userAnswers.filter(a => a !== null && a !== undefined).length;
    const reward = recordSession({
      kind: isMockTest ? 'mock' : 'practice',
      questions: answered,
      correct: score,
      scheduled: sessionStart.current.scheduled,
    });
    completeScheduledTask(sessionStart.current.slot, sessionStart.current.at);
    setSessionSummary({ reward, logged, scheduled: sessionStart.current.scheduled });
    markDirty('state', `p:${localPaper.id}`);
    syncEngine?.schedulePush();

    // Update and persist topic mastery (synced with the state document)
    if (selectedTopic) {
      const updated = recordTopicResult(topicProgress, selectedTopic, prefs?.examType, percentage);
      setTopicProgress(updated);
      saveTopicProgressToStorage(updated);
    }

    // Determine section / subject
    const subjectName = selectedTopic?.section || (questions[0]?.section) || prefs?.subject || 'General';

    // Record multi-attempt history and derive performance trend
    const { attemptNumber, previousBestPercentage, previousAttemptPercentage } = recordQuizAttempt({
      score,
      total,
      topicId: selectedTopic?.id,
      topicName: selectedTopic?.name || (isMockTest ? `${prefs?.examType} Mock Test` : undefined),
      section: subjectName,
      subject: subjectName,
      examType: prefs?.examType,
      timeSpentSeconds
    });

    // Save full attempted exam paper into Firestore if user is authenticated
    if (currentUser) {
      await saveExamPaperToHistory({
        userId: currentUser.uid,
        examType: prefs?.examType || 'General Exam',
        topicId: selectedTopic?.id,
        topicName: selectedTopic?.name || (isMockTest ? `${prefs?.examType} Full Mock Test` : 'Practice Quiz'),
        section: subjectName,
        subject: subjectName,
        score,
        total,
        accuracy: percentage,
        timeSpentSeconds,
        questions,
        userAnswers
      });
      // Refresh local list
      loadExamHistory(currentUser.uid);
    }

    setLastResult({ score, total });
    setReviewData({
      questions,
      userAnswers,
      score,
      total,
      timeSpentSeconds,
      topicId: selectedTopic?.id,
      topicName: selectedTopic?.name || (isMockTest ? `${prefs?.examType} Full Mock Test` : undefined),
      section: subjectName,
      subject: subjectName,
      examType: prefs?.examType,
      attemptNumber,
      previousBestPercentage,
      previousAttemptPercentage
    });
    setCurrentView(View.RESULT);
  };

  const handleRevisionComplete = (submission: { questions: Question[]; answers: (number | null)[]; marked: string[]; timeSpentSeconds: number }) => {
    const outcome = gradeRevision(submission.questions, submission.answers, submission.marked);
    const reward = recordSession({
      kind: 'revision',
      questions: outcome.reviewed,
      correct: outcome.correct,
      mastered: outcome.mastered,
      scheduled: sessionStart.current.scheduled,
    });
    completeScheduledTask(sessionStart.current.slot, sessionStart.current.at);
    setSessionSummary({ reward, revision: outcome, scheduled: sessionStart.current.scheduled });
    // Revision sets go into test history too, so they can be reviewed later.
    if (outcome.reviewed > 0) {
      const revisionPaper = makeLocalPaper({
        examType: prefs?.examType || lastPrefs?.examType || 'Revision',
        className: prefs?.className,
        language: prefs?.language,
        subject: 'Revision',
        section: 'Revision',
        topicName: revisionKind === 'daily' ? 'Daily revision set' : 'Weekly review set',
        mode: 'practice',
        score: outcome.correct,
        total: outcome.reviewed,
        timeSpentSeconds: submission.timeSpentSeconds,
        questions: submission.questions,
        userAnswers: submission.answers,
        marked: submission.marked,
      });
      setLocalPapers(prev => [summarize(revisionPaper), ...prev]);
      saveLocalPaper(revisionPaper).then(() => { markDirty('state', `p:${revisionPaper.id}`); syncEngine?.schedulePush(); }).catch(() => {});
    }
    syncEngine?.schedulePush();
    setLastResult({ score: outcome.correct, total: outcome.reviewed });
    setReviewData({
      questions: submission.questions,
      userAnswers: submission.answers,
      score: outcome.correct,
      total: outcome.reviewed,
      timeSpentSeconds: submission.timeSpentSeconds,
      topicName: revisionKind === 'daily' ? "Today's revision" : 'Weekly review',
      section: 'Revision',
      subject: 'Revision',
      attemptNumber: 1,
    });
    setCurrentView(View.RESULT);
  };

  // Until a key is added, AI Core setup is the only screen: no header navigation, logo stays put.
  // Not when a course is already on the phone: its saved papers need no key.
  const courseOnPhone = useMemo(() => !!syllabus || !!savedSyllabus(lastPrefs), [syllabus, lastPrefs]);
  const setupLocked = currentView === View.MODEL_SELECT && !courseOnPhone && !hasAnyStoredKey(apiKeys, ignoreSystemKeys);

  const handleGoHome = () => {
    if (setupLocked) return;
    setIsRevision(false);
    setCurrentView(syllabus ? View.DASHBOARD : View.SETUP);
    setSelectedTopic(undefined);
    setIsMockTest(false);
  };

  /** Back from Review & Solutions: to History when it was opened there. */
  const leaveReview = () => {
    if (reviewFrom === View.HISTORY) setCurrentView(View.HISTORY);
    else setCurrentView(isRevision ? View.RESULT : syllabus ? View.DASHBOARD : View.RESULT);
  };

  // Android hardware back button: step back through the main views instead of
  // closing the app mid-quiz. Returning false lets the bridge minimise the app.
  useEffect(() => {
    if (!isNativeApp()) return;
    setBackButtonHandler(() => {
      // An open overlay (the camera, a sheet) closes first, on every screen.
      if (handleOverlayBack()) return true;
      switch (currentView) {
        case View.QUIZ:
        case View.REVISION:
          // The exam screen's own Stay / Leave sheet; while questions are still loading there is nothing to lose.
          if (!requestExamExit()) handleGoHome();
          return true;
        case View.SETTINGS:
          if (settingsPage !== 'hub') { setSettingsPage('hub'); return true; }
          handleGoHome();
          return true;
        case View.LENS:
          if (lensBack.current?.()) return true;
          handleGoHome();
          return true;
        case View.REVIEW:
          leaveReview();
          return true;
        case View.STUDY:
        case View.TIMETABLE:
        case View.RESULT:
        case View.INTERVIEW:
        case View.HISTORY:
          handleGoHome();
          return true;
        case View.DASHBOARD:
          setCurrentView(View.SETUP);
          return true;
        case View.MODEL_SELECT:
          if (!setupLocked) {
            setCurrentView(syllabus ? View.DASHBOARD : View.SETUP);
            return true;
          }
          return false;
        default:
          return false;
      }
    });
    return () => setBackButtonHandler(null);
  }, [currentView, syllabus, setupLocked, settingsPage, reviewFrom, isRevision]);

  const handleReviewStoredExam = async (listed: HistoryPaper) => {
    // Papers on this device are listed without questions: load this one now.
    const paper = listed.questions && listed.userAnswers ? listed : (listed.id ? await getLocalPaper(listed.id) : null);
    if (!paper?.questions || !paper.userAnswers) return;
    setReviewData({
      questions: paper.questions,
      userAnswers: paper.userAnswers,
      score: paper.score,
      total: paper.total,
      timeSpentSeconds: paper.timeSpentSeconds,
      topicId: paper.topicId,
      topicName: paper.topicName,
      section: paper.section,
      subject: paper.subject,
      examType: paper.examType,
      attemptNumber: 1
    });
    setReviewFrom(View.HISTORY);
    setCurrentView(View.REVIEW);
  };

  const handleDeleteStoredExam = async (paperId: string) => {
    if (paperId.startsWith('local-')) {
      await deleteLocalPaper(paperId);
      setLocalPapers(prev => prev.filter(p => p.id !== paperId));
      return;
    }
    const success = await deleteExamPaper(paperId);
    if (success && currentUser) {
      loadExamHistory(currentUser.uid);
    }
  };

  // Weak concepts from past papers of this exam, fed into the next paper.
  const weakConcepts = useMemo(
    () => (prefs ? findWeakConcepts(localPapers, { examType: prefs.examType }) : []),
    [localPapers, prefs?.examType]);

  // Progress of this syllabus only, under its own topic ids.
  const courseProgress = useMemo(() => syllabusProgress(syllabus, topicProgress, prefs?.examType), [syllabus, topicProgress, prefs?.examType]);
  const nextTopic = useMemo(() => {
    if (!syllabus) return null;
    const topic = practiceOrder(syllabus, topicProgress, prefs?.examType)[0];
    return topic ? { topic, allDone: openTopics(syllabus, topicProgress, prefs?.examType).length === 0 } : null;
  }, [syllabus, topicProgress, prefs?.examType]);

  // Keep five practice sets for the next topics, the papers behind the next
  // alarms and the mock test's first questions ready (services/paperPrep).
  // Not while a paper is being written or something is loading; a set that is
  // already whole needs no AI, so its replacement is written while it is taken.
  // Moving between other screens doesn't interrupt it (a cancelled request is a wasted one).
  const takingWholePaper = currentView === View.QUIZ && !!quizCached?.complete;
  const canPrepare = !isStorageLoading && !detailsPending
    && (takingWholePaper || ![View.QUIZ, View.REVISION, View.LOADING, View.INTERVIEW, View.LENS, View.MODEL_SELECT].includes(currentView));
  const slotsKey = useMemo(() => JSON.stringify(study.slots.map(s => [s.id, s.updatedAt])), [study.slots]);
  const prepareInput = useRef({ slots: study.slots, progress: topicProgress, weak: weakConcepts });
  prepareInput.current = { slots: study.slots, progress: topicProgress, weak: weakConcepts };
  const papersReady = useRef<ReturnType<typeof keepPapersReady> | null>(null);
  useEffect(() => {
    if (!canPrepare || !hasAnyStoredKey(apiKeys, ignoreSystemKeys)) return;
    const forPrefs: UserPreferences | null = prefs || (lastPrefs?.examType ? {
      ...DEFAULT_PREFS, ...lastPrefs, customContext: loadCustomContext(lastPrefs.examType) || undefined,
      aiConfig: aiConfig || undefined, apiKeys, ignoreSystemKeys, aiPriority: loadAIPriority(),
    } : null);
    const forSyllabus = syllabus || savedSyllabus(lastPrefs);
    if (!forPrefs || !forSyllabus) return;
    const keeper = keepPapersReady(() => ({ prefs: forPrefs, syllabus: forSyllabus, ...prepareInput.current }));
    papersReady.current = keeper;
    const t = setTimeout(keeper.kick, 1500);
    return () => { clearTimeout(t); keeper.stop(); papersReady.current = null; };
  }, [canPrepare, syllabus, prefs, lastPrefs, apiKeys, ignoreSystemKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  // A set was opened, a topic completed, an alarm changed: top up.
  useEffect(() => { papersReady.current?.kick(); }, [quizRun, topicProgress, slotsKey]);

  /** Sets ready to open with no connection, for the syllabus screen. */
  const [readyCount, setReadyCount] = useState(0);
  useEffect(() => {
    if (!prefs || !syllabus || currentView !== View.DASHBOARD) return;
    let alive = true;
    const count = () => { readySets(prefs, syllabus, topicProgress).then(n => { if (alive) setReadyCount(n); }).catch(() => {}); };
    count();
    const off = onCachedPaperChange(() => setTimeout(count, 300)); // once it is stored
    return () => { alive = false; off(); };
  }, [prefs, syllabus, topicProgress, currentView]);

  const pastPaperCount = useMemo(
    () => (prefs ? localPapers.filter(p => p.examType.toLowerCase() === prefs.examType.toLowerCase()).length : 0),
    [localPapers, prefs?.examType]);
  // History: papers on this device, plus cloud papers (web sign-in) not already listed.
  const historyPapers: HistoryPaper[] = useMemo(() => {
    const near = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) < 15000;
    const cloud = examHistory.filter(c => !localPapers.some(l => l.score === c.score && l.total === c.total && near(l.createdAt, c.createdAt)));
    return [...localPapers, ...cloud].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [localPapers, examHistory]);

  // First start: sign in (Google or email) or play as a guest, before anything else.
  const [authWaitOver, setAuthWaitOver] = useState(false);
  useEffect(() => {
    if (onboarded) return;
    const t = setTimeout(() => setAuthWaitOver(true), 2500);
    return () => clearTimeout(t);
  }, [onboarded]);
  useEffect(() => {
    if (!onboarded && syncStatus?.user) { markOnboarded('account'); setOnboarded(true); }
  }, [onboarded, syncStatus?.user]);
  if (!onboarded && !syncStatus?.user) {
    // Wait briefly for a saved sign-in (an update from an older version), so it doesn't flash.
    if (!syncStatus?.authReady && !authWaitOver) return <div className="h-screen h-dvh w-full bg-[#FAF9F6]" aria-busy="true" />;
    return <WelcomeScreen engine={syncEngine} status={syncStatus} onGuest={() => { markOnboarded('guest'); setOnboarded(true); }} />;
  }

  // Home, research and the syllabus share one page: the exam card stays where the student tapped it.
  const homeScreens = [View.SETUP, View.LOADING, View.DASHBOARD].includes(currentView);
  const screenKey = `${homeScreens ? 'home' : currentView}|${currentView === View.SETTINGS ? settingsPage : ''}|${topRev}`;

  return (
    <Layout
      onGoHome={handleGoHome}
      showNav={!setupLocked}
      screenKey={screenKey}
      disableScroll={currentView === View.QUIZ || currentView === View.REVISION}
      focusMode={currentView === View.QUIZ || currentView === View.REVISION}
      headerExtra={
        <div className="flex items-center gap-2">
          {currentView !== View.STUDY && <StreakChip game={study.game} due={study.due.length} onClick={() => openStudy('today')} />}
          <button type="button" onClick={() => openSettings('hub')} aria-label="Settings" title="Settings (profile, account, alarms, AI keys)"
            aria-current={currentView === View.SETTINGS ? 'page' : undefined}
            className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${currentView === View.SETTINGS ? 'border-[#F0D5C6] bg-[#F8E4D9] text-[#C96442]' : 'border-[#E5E2DC] bg-white text-[#45433F] hover:text-[#C96442]'}`}>
            <SettingsIcon className="h-5 w-5" />
          </button>
        </div>
      }
      bottomNav={<BottomNav active={navTab} onSelect={selectTab} badges={{ plan: study.due.length ? (study.due.length > 99 ? '99+' : study.due.length) : undefined }} />}
    >
      <ErrorBoundary>
       <Suspense fallback={<ViewLoading />}>
        {storageNotice && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs px-4 py-2 rounded-xl mb-4 flex items-center justify-between">
            <span>{storageNotice}</span>
            <button onClick={() => setStorageNotice(null)} className="text-amber-500 font-bold ml-2">✕</button>
          </div>
        )}

        {currentView === View.MODEL_SELECT && (
          <ModelSelector
            key={studentRev}
            onSelect={handleModelSelect}
          />
        )}

        {(currentView === View.SETUP || currentView === View.DASHBOARD) && !setupLocked && (
          <HomeModules
            examType={activeExam}
            onStartRevision={() => handleStartRevision('daily')}
            onOpenMistakes={() => openStudy('mistakes')}
            onOpenPlan={() => openStudy('today')}
            onOpenProgress={() => openSettings('badges')}
          />
        )}

        {currentView === View.SETUP && (
          <SetupScreen
            onComplete={handleSetupComplete}
            onChangeAI={() => { setError(null); setCurrentView(View.MODEL_SELECT); }}
            errorMessage={error}
            onDismissError={() => setError(null)}
            onRetry={prefs ? () => { clearCooldowns(); handleSetupComplete(prefs); } : undefined}
            initialValues={prefs || (lastPrefs ? { ...DEFAULT_PREFS, ...lastPrefs } : undefined)}
            coreVerified={coreVerified}
          />
        )}

        {currentView === View.LOADING && fileProgress && (
          <div role="status" aria-live="polite" className="mx-auto mb-3 flex w-full max-w-3xl items-center gap-3 rounded-2xl border border-[#F0D5C6] bg-[#FCF3EE] px-4 py-3 text-[14px] font-semibold text-[#7A3E26]">
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[#C96442] border-t-transparent" aria-hidden="true" />
            <span className="min-w-0">{fileProgress}</span>
          </div>
        )}

        {currentView === View.LOADING && prefs && (
          <ResearchSyllabusView syllabus={null} prefs={prefs} weakConcepts={weakConcepts} pastPapers={pastPaperCount} />
        )}

        {currentView === View.DASHBOARD && syllabus && prefs && (
          isStorageLoading ? (
            <div className="space-y-8 p-6 max-w-5xl mx-auto">
              <LoadingSkeleton type="metrics" />
              <LoadingSkeleton type="topic" count={3} />
            </div>
          ) : (
            <ResearchSyllabusView
              syllabus={syllabus}
              prefs={prefs}
              topicProgress={courseProgress}
              nextUp={nextTopic ? { ...nextTopic, ready: Math.min(readyCount, BUFFER_SETS), target: BUFFER_SETS, onStart: () => startNextOf(practiceOrder(syllabus, topicProgress, prefs.examType), false) } : undefined}
              researchedAt={researchedAt}
              onStartPractice={t => handleStartPractice(t)}
              onStartMock={() => handleStartMock()}
              onStartInterview={() => setCurrentView(View.INTERVIEW)}
              onOpenHistory={() => setCurrentView(View.HISTORY)}
              onRefresh={() => { clearCooldowns(); handleSetupComplete(prefs, { refresh: true }); }}
              detailsPending={detailsPending}
              weakConcepts={weakConcepts}
              pastPapers={pastPaperCount}
            />
          )
        )}

        {currentView === View.INTERVIEW && prefs && (
          <InterviewSession
            prefs={prefs}
            onBack={handleGoHome}
          />
        )}

        {currentView === View.QUIZ && prefs && (
          <Quiz
            key={quizRun}
            cached={quizCached}
            onPaperId={onPaperId}
            topic={selectedTopic}
            prefs={prefs}
            syllabus={syllabus}
            isMock={isMockTest}
            onComplete={handleQuizComplete}
            onCancel={handleGoHome}
            onOpenSettings={() => setCurrentView(View.MODEL_SELECT)}
            weakConcepts={weakConcepts}
            onOpenSaved={openSavedPaper}
          />
        )}

        {currentView === View.STUDY && (
          <StudyHub
            key={studyTab}
            initialTab={studyTab}
            examType={activeExam}
            courses={courseActions}
            syllabus={syllabus}
            engine={syncEngine}
            syncStatus={syncStatus}
            onBack={handleGoHome}
            onStartRevision={kind => handleStartRevision(kind)}
            onStartSlot={slot => startSlot(slot)}
            onOpenHistory={() => setCurrentView(View.HISTORY)}
            onOpenTimetable={() => setCurrentView(View.TIMETABLE)}
            onOpenAccount={() => openSettings('account')}
            historyCount={historyPapers.length}
          />
        )}

        {currentView === View.SETTINGS && (
          <SettingsHub
            page={settingsPage}
            onPage={setSettingsPage}
            engine={syncEngine}
            syncStatus={syncStatus}
            prefs={lastPrefs}
            onChangeExam={() => setCurrentView(View.SETUP)}
            onOpenAICore={() => setCurrentView(View.MODEL_SELECT)}
            onOpenHistory={() => setCurrentView(View.HISTORY)}
            onOpenTimetable={() => setCurrentView(View.TIMETABLE)}
            historyCount={historyPapers.length}
          />
        )}

        {currentView === View.LENS && (
          <LensView
            prefs={{
              ...(prefs || { ...DEFAULT_PREFS, ...(lastPrefs || {}) }),
              aiConfig: aiConfig || undefined,
              apiKeys: apiKeys.length ? apiKeys : readSavedKeys(),
              ignoreSystemKeys,
              aiPriority: loadAIPriority(),
            }}
            backRef={lensBack}
            onOpenAICore={() => setCurrentView(View.MODEL_SELECT)}
          />
        )}

        {currentView === View.TIMETABLE && (
          <div className="mx-auto w-full max-w-3xl space-y-4 py-2 sm:py-4">
            <h1 className="px-1 font-display text-[22px] font-extrabold text-[#1F1E1D]">Timetable</h1>
            <TimetablePanel slots={study.slots} settings={study.settings} syllabus={syllabus} examType={prefs?.examType || lastPrefs?.examType} onStartSlot={slot => startSlot(slot)} />
          </div>
        )}

        {currentView === View.REVISION && (
          <RevisionSession
            kind={revisionKind}
            prefs={prefs || { ...DEFAULT_PREFS, ...(lastPrefs || {}) }}
            examType={activeExam}
            onSubmit={(_, sub) => handleRevisionComplete(sub)}
            onExit={() => openStudy('today')}
          />
        )}

        {currentView === View.RESULT && lastResult && (
          <ResultScreen
            score={lastResult.score}
            total={lastResult.total}
            syllabus={isRevision ? null : syllabus}
            wrong={isMockTest && reviewData ? reviewData.userAnswers.filter(a => a !== null && a !== undefined).length - lastResult.score : undefined}
            examType={isRevision ? undefined : prefs?.examType}
            topicName={reviewData?.topicName || selectedTopic?.name}
            subject={reviewData?.subject || selectedTopic?.section}
            extra={sessionSummary ? <RewardBanner summary={sessionSummary} onOpenStudy={() => openStudy('mistakes')} /> : null}
            onRestart={() => (isRevision ? handleStartRevision(revisionKind) : handleRetake())}
            onGoHome={handleGoHome}
            onReview={() => { setReviewFrom(View.RESULT); setCurrentView(View.REVIEW); }}
          />
        )}

        {currentView === View.REVIEW && reviewData && (
          <ReviewScreen
            questions={reviewData.questions}
            userAnswers={reviewData.userAnswers}
            score={reviewData.score}
            total={reviewData.total}
            timeSpentSeconds={reviewData.timeSpentSeconds}
            topicName={reviewData.topicName}
            examType={reviewData.examType}
            attemptNumber={reviewData.attemptNumber}
            previousBestPercentage={reviewData.previousBestPercentage}
            previousAttemptPercentage={reviewData.previousAttemptPercentage}
            onBack={leaveReview}
          />
        )}

        {currentView === View.HISTORY && (
          <ExamHistoryAnalytics
            user={currentUser}
            history={historyPapers}
            onReviewExam={handleReviewStoredExam}
            onDeleteExam={handleDeleteStoredExam}
          />
        )}
        <PaperChoiceSheet
          choice={paperChoice}
          onSaved={() => { const c = paperChoice; setPaperChoice(null); c?.open(c.paper); }}
          onNew={() => { const c = paperChoice; setPaperChoice(null); c?.open(null); }}
          onClose={() => setPaperChoice(null)}
        />
       </Suspense>
      </ErrorBoundary>
    </Layout>
  );
};

export default App;
