import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import SetupScreen from './components/SetupScreen';
import { ResearchSyllabusView } from './components/syllabus/ResearchSyllabusView';
import { cacheSyllabus, getCachedSyllabus, mergeSyllabusDetails } from './services/syllabus';
import Quiz from './components/Quiz';
import ResultScreen from './components/ResultScreen';
import ReviewScreen from './components/ReviewScreen';
import InterviewSession from './components/InterviewSession';
import ModelSelector, { CORE_UNVERIFIED_KEY } from './components/ModelSelector';
import { ExamHistoryAnalytics } from './components/ExamHistoryAnalytics';
import { listLocalPapers, saveLocalPaper, deleteLocalPaper, makeLocalPaper, type LocalExamPaper, type HistoryPaper } from './services/localHistory';
import { findWeakConcepts } from './services/weakAreas';
import { LoadingSkeleton } from './components/ui/LoadingSkeleton';
import { Topic, Question, ReviewData, UserPreferences, SyllabusData, AIConfig, AIKeyEntry, TopicProgress } from './types';
import { clearCooldowns, sanitizeAIConfig, loadAIPriority, fetchDynamicSyllabus, fetchQuickSyllabus, formatError, hasAnyStoredKey, NO_KEYS_MESSAGE, OPENROUTER_FREE_MODELS, OPENROUTER_FREE_ROUTER } from './services/aiService';
import {
  loadTopicProgressFromStorage,
  saveTopicProgressToStorage,
  recordQuizAttempt,
  safeGetItem,
  safeSetItem
} from './services/storageService';
import {
  auth,
  signInWithGoogle,
  signOutUser,
  syncUserProfile,
  saveExamPaperToHistory,
  loadUserExamHistory,
  deleteExamPaper,
  UserProfile,
  StoredExamPaper
} from './firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { isNativeApp, setBackButtonHandler } from './lib/native';

enum View {
  MODEL_SELECT,
  SETUP,
  LOADING,
  DASHBOARD,
  QUIZ,
  RESULT,
  REVIEW,
  INTERVIEW,
  HISTORY
}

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
  const [aiConfig, setAiConfig] = useState<AIConfig | null>({
    provider: 'google',
    model: 'gemini-3-flash-preview'
  });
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

  // Firebase Auth & Cloud Exam History State
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [examHistory, setExamHistory] = useState<StoredExamPaper[]>([]);
  // Every attempted paper, saved on this device (local-first, no sign-in needed).
  const [localPapers, setLocalPapers] = useState<LocalExamPaper[]>([]);
  useEffect(() => { listLocalPapers().then(setLocalPapers).catch(() => {}); }, []);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);

  // Auto-listen to Firebase Auth State changes & sync user profile
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const profile = await syncUserProfile(user);
          setCurrentUser(profile);

          // NOTE: profile.apiKey is an internal EduQuest identifier (EQ-AI-...),
          // not a Gemini key. It used to be injected into the Google key pool,
          // which replaced the student's real Gemini key and broke every AI call
          // after sign-in. It is intentionally NOT added to the AI key pool.

          // Fetch user's attempted exam papers from Firestore
          loadExamHistory(user.uid);
        } catch (e) {
          console.error("Error syncing profile on auth change:", e);
        }
      } else {
        setCurrentUser(null);
        setExamHistory([]);
      }
    });

    return () => unsubscribe();
  }, []);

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

  const handleSetupComplete = async (userPrefs: UserPreferences, options: { refresh?: boolean } = {}) => {
    setError(null);
    const requestId = ++researchRequest.current;
    const finalPrefs: UserPreferences = {
      ...userPrefs,
      aiConfig: aiConfig || undefined,
      apiKeys: apiKeys.length > 0 ? apiKeys : undefined,
      ignoreSystemKeys,
      aiPriority: loadAIPriority(),
    };
    setPrefs(finalPrefs);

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

    // Same exam researched in the last 7 days: show it at once (Refresh researches again).
    const cached = options.refresh ? null : getCachedSyllabus(finalPrefs);
    if (cached) {
      setSyllabus(cached.data);
      setResearchedAt(cached.at);
      setDetailsPending(false);
      setCurrentView(View.DASHBOARD);
      if (!cached.data.detailed) addDetails(cached.data);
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
        console.warn('Quick syllabus failed, running the full research:', formatError(quickErr));
        data = await fetchDynamicSyllabus(finalPrefs);
        quick = false;
      }
      if (requestId !== researchRequest.current) return;
      cacheSyllabus(finalPrefs, quick ? data : { ...data, detailed: true });
      setSyllabus(data);
      setResearchedAt(Date.now());
      markCoreVerified(); // a provider answered, so the key works
      setCurrentView(View.DASHBOARD);
      if (quick) addDetails(data);
    } catch (err: any) {
      if (requestId !== researchRequest.current) return;
      console.error("Research failed:", err);
      const errorMessage = formatError(err);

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

  const handleStartPractice = (topic: Topic) => {
    setSelectedTopic(topic);
    setIsMockTest(false);
    setCurrentView(View.QUIZ);
  };

  const handleStartMock = () => {
    setSelectedTopic(undefined);
    setIsMockTest(true);
    setCurrentView(View.QUIZ);
  };

  // Safe topic progress and config hydration
  useEffect(() => {
    setIsStorageLoading(true);
    try {
      const { progress, error: storageErr } = loadTopicProgressFromStorage();
      setTopicProgress(progress);
      if (storageErr) {
        setStorageNotice(storageErr);
      }

      const savedIgnore = safeGetItem('edu_quest_ignore_system_keys');
      if (savedIgnore) {
        setIgnoreSystemKeys(savedIgnore === 'true');
      }

      const savedConfig = safeGetItem('edu_quest_ai_config');
      const savedKeys = safeGetItem('edu_quest_all_keys');

      // First launch (e.g. fresh Android install, which ships with no keys):
      // send the student to the AI Core screen with the free-key guide instead
      // of letting the first syllabus request fail with an auth error.
      let savedKeyEntries: AIKeyEntry[] = [];
      try {
        savedKeyEntries = Object.entries(JSON.parse(savedKeys || '{}'))
          .filter(([, key]) => typeof key === 'string' && key)
          .map(([provider, key]) => ({ provider: provider as any, key: key as string, status: 'active' as const, usageCount: 0 }));
      } catch { /* ignore malformed storage */ }
      if (!hasAnyStoredKey(savedKeyEntries, savedIgnore === 'true')) {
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
    setLocalPapers(prev => [localPaper, ...prev]);
    saveLocalPaper(localPaper).catch(() => {});

    // Update and persist topic mastery
    if (selectedTopic) {
      const existing = topicProgress.find(p => p.topicId === selectedTopic.id);
      const newProgress: TopicProgress = {
        topicId: selectedTopic.id,
        lastPracticed: Date.now(),
        masteryLevel: existing ? Math.max(existing.masteryLevel, percentage) : percentage,
        attempts: (existing?.attempts || 0) + 1
      };
      const updated = [...topicProgress.filter(p => p.topicId !== selectedTopic.id), newProgress];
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

  // Until a key is added, AI Core setup is the only screen: no header navigation, logo stays put.
  const setupLocked = currentView === View.MODEL_SELECT && !hasAnyStoredKey(apiKeys, ignoreSystemKeys);

  const handleGoHome = () => {
    if (setupLocked) return;
    setCurrentView(syllabus ? View.DASHBOARD : View.SETUP);
    setSelectedTopic(undefined);
    setIsMockTest(false);
  };

  // Android hardware back button: step back through the main views instead of
  // closing the app mid-quiz. Returning false lets the bridge minimise the app.
  useEffect(() => {
    if (!isNativeApp()) return;
    setBackButtonHandler(() => {
      switch (currentView) {
        case View.QUIZ:
          return window.confirm('Leave this test? Your answers will be lost.') ? (handleGoHome(), true) : true;
        case View.RESULT:
        case View.REVIEW:
        case View.INTERVIEW:
        case View.HISTORY:
          handleGoHome();
          return true;
        case View.DASHBOARD:
          setCurrentView(View.SETUP);
          return true;
        case View.MODEL_SELECT:
          if (hasAnyStoredKey(apiKeys, ignoreSystemKeys)) {
            setCurrentView(syllabus ? View.DASHBOARD : View.SETUP);
            return true;
          }
          return false;
        default:
          return false;
      }
    });
    return () => setBackButtonHandler(null);
  }, [currentView, syllabus, apiKeys, ignoreSystemKeys]);

  const handleReviewStoredExam = (paper: HistoryPaper) => {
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
  const pastPaperCount = useMemo(
    () => (prefs ? localPapers.filter(p => p.examType.toLowerCase() === prefs.examType.toLowerCase()).length : 0),
    [localPapers, prefs?.examType]);
  // History: papers on this device, plus cloud papers (web sign-in) not already listed.
  const historyPapers: HistoryPaper[] = useMemo(() => {
    const near = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) < 15000;
    const cloud = examHistory.filter(c => !localPapers.some(l => l.score === c.score && l.total === c.total && near(l.createdAt, c.createdAt)));
    return [...localPapers, ...cloud].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [localPapers, examHistory]);

  return (
    <Layout
      onGoHome={handleGoHome}
      showNav={!setupLocked}
      onReviewPaper={() => setCurrentView(View.REVIEW)}
      onOpenHistory={() => setCurrentView(View.HISTORY)}
      hasReviewData={!!reviewData}
      title={syllabus?.title}
      disableScroll={currentView === View.QUIZ}
      focusMode={currentView === View.QUIZ}
      user={currentUser}
      onSignIn={handleGoogleSignIn}
      onSignOut={handleSignOut}
    >
      <ErrorBoundary>
        {storageNotice && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs px-4 py-2 rounded-xl mb-4 flex items-center justify-between">
            <span>{storageNotice}</span>
            <button onClick={() => setStorageNotice(null)} className="text-amber-500 font-bold ml-2">✕</button>
          </div>
        )}

        {currentView === View.MODEL_SELECT && (
          <ModelSelector
            onSelect={handleModelSelect}
          />
        )}

        {currentView === View.SETUP && (
          <SetupScreen
            onComplete={handleSetupComplete}
            onChangeAI={() => { setError(null); setCurrentView(View.MODEL_SELECT); }}
            errorMessage={error}
            onDismissError={() => setError(null)}
            onRetry={prefs ? () => { clearCooldowns(); handleSetupComplete(prefs); } : undefined}
            initialValues={prefs || undefined}
            coreVerified={coreVerified}
          />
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
              topicProgress={topicProgress}
              researchedAt={researchedAt}
              onStartPractice={handleStartPractice}
              onStartMock={handleStartMock}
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
            topic={selectedTopic}
            prefs={prefs}
            syllabus={syllabus}
            isMock={isMockTest}
            onComplete={handleQuizComplete}
            onCancel={handleGoHome}
            onOpenSettings={() => setCurrentView(View.MODEL_SELECT)}
            weakConcepts={weakConcepts}
          />
        )}

        {currentView === View.RESULT && lastResult && (
          <ResultScreen
            score={lastResult.score}
            total={lastResult.total}
            syllabus={syllabus}
            wrong={isMockTest && reviewData ? reviewData.userAnswers.filter(a => a !== null && a !== undefined).length - lastResult.score : undefined}
            examType={prefs?.examType}
            topicName={reviewData?.topicName || selectedTopic?.name}
            subject={reviewData?.subject || selectedTopic?.section}
            onRestart={() => setCurrentView(View.QUIZ)}
            onGoHome={handleGoHome}
            onReview={() => setCurrentView(View.REVIEW)}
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
            onBack={() => setCurrentView(syllabus ? View.DASHBOARD : View.RESULT)}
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
      </ErrorBoundary>
    </Layout>
  );
};

export default App;
