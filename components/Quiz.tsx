
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Question, QuizState, Topic, UserPreferences, SyllabusData } from '../types';
import { generateQuestions, formatError } from '../services/aiService';
import { AIStatus } from './AIStatus';
import { TimerDisplay } from './quiz/TimerDisplay';
import { QuestionPalette } from './quiz/QuestionPalette';
import { QuestionCard } from './quiz/QuestionCard';
import { ChevronDown, Layout, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface QuizProps {
  topic?: Topic;
  prefs: UserPreferences;
  syllabus?: SyllabusData | null;
  isMock?: boolean;
  onComplete: (score: number, questions: Question[], userAnswers: (number | null)[], totalOverride?: number, timeSpentSeconds?: number) => void;
  onCancel: () => void;
}

const Quiz: React.FC<QuizProps> = ({ topic, prefs, syllabus, isMock, onComplete, onCancel }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<QuizState | null>(null);
  const [showExplanation, setShowExplanation] = useState(false);
  const [totalTimeLeft, setTotalTimeLeft] = useState(isMock ? 3600 : 900);
  const [showPalette, setShowPalette] = useState(false);
  const [showSectionMenu, setShowSectionMenu] = useState(false);
  const [intendedTotal, setIntendedTotal] = useState(isMock ? 35 : 10);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const targetTimePerQuestion = useMemo(() => {
    if (!state || state.questions.length === 0) return 60;
    const totalSeconds = isMock ? totalTimeLeft : 900;
    const divisor = Math.max(state.questions.length, intendedTotal);
    return Math.floor(totalSeconds / divisor);
  }, [state?.questions.length, intendedTotal, isMock, totalTimeLeft]);

  const getTimeStatusColor = (seconds: number) => {
    if (seconds < targetTimePerQuestion * 0.7) return 'text-green-500';
    if (seconds < targetTimePerQuestion) return 'text-yellow-500';
    return 'text-red-500';
  };

  useEffect(() => {
    if (isMock && syllabus?.duration) {
      const match = syllabus.duration.match(/\d+/);
      if (match) {
        const minutes = parseInt(match[0], 10);
        setTotalTimeLeft(minutes * 60);
      }
    }
  }, [isMock, syllabus]);
  const [questionSeconds, setQuestionSeconds] = useState(0);
  const [isTimeBlinking, setIsTimeBlinking] = useState(false);
  
  const [retryCount, setRetryCount] = useState(0);
  const timerRef = useRef<number | null>(null);
  const questionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    async function loadQuestions() {
      setLoading(true);
      setError(null);
      try {
        const targetTopic = topic || { 
          id: 'full-mock', 
          name: syllabus?.title || `${prefs.examType} Mock Test`, 
          description: 'Comprehensive Exam Simulation', 
          section: 'Mock' 
        };
        
        let totalTargetCount = isMock ? 35 : 10;
        let sectionDistribution: { name: string, count: number }[] = [];

        if (isMock && syllabus?.sections) {
          // Calculate distribution from syllabus
          sectionDistribution = syllabus.sections.map(s => ({
            name: s.name,
            count: s.questionCount || Math.floor(35 / syllabus.sections.length)
          }));
          
          totalTargetCount = sectionDistribution.reduce((acc, s) => acc + s.count, 0);
          // Cap at 150 for performance
          if (totalTargetCount > 150) {
            const scale = 150 / totalTargetCount;
            sectionDistribution = sectionDistribution.map(s => ({
              ...s,
              count: Math.max(1, Math.floor(s.count * scale))
            }));
            totalTargetCount = sectionDistribution.reduce((acc, s) => acc + s.count, 0);
          }
        } else if (isMock && syllabus?.totalQuestions) {
          const match = syllabus.totalQuestions.match(/\d+/);
          if (match) {
            totalTargetCount = Math.min(parseInt(match[0], 10), 100); 
          }
        }

        setIntendedTotal(totalTargetCount);

        // Initial batch of 10 (or less if total is less)
        const initialCount = Math.min(totalTargetCount, 10);
        let initialQuestions: Question[] = [];

        if (isMock && sectionDistribution.length > 0) {
          // Get a mix for the initial batch
          const firstSection = sectionDistribution[0];
          const countForFirst = Math.min(initialCount, firstSection.count);
          initialQuestions = await generateQuestions(targetTopic, prefs, countForFirst, syllabus, firstSection.name);
          initialQuestions = initialQuestions.map(q => ({ ...q, section: firstSection.name }));
        } else {
          initialQuestions = await generateQuestions(targetTopic, prefs, initialCount, syllabus);
        }

        setState({
          questions: initialQuestions,
          currentIndex: 0,
          score: 0,
          userAnswers: Array(initialQuestions.length).fill(null),
          touchedIndices: [0],
          isComplete: false,
          startTime: Date.now()
        });
        setLoading(false);

        // Background generation for the rest
        if (totalTargetCount > initialQuestions.length) {
          const fetchRemaining = async () => {
            if (isMock && sectionDistribution.length > 0) {
              // Generate section by section
              for (const section of sectionDistribution) {
                let fetchedForSection = (section.name === sectionDistribution[0].name) ? initialQuestions.length : 0;
                const remainingForSection = section.count - fetchedForSection;
                
                let currentBatchFetched = 0;
                while (currentBatchFetched < remainingForSection) {
                  const batchSize = Math.min(5, remainingForSection - currentBatchFetched);
                  try {
                    const moreQuestions = await generateQuestions(targetTopic, prefs, batchSize, syllabus, section.name);
                    const processedMore = moreQuestions.map((q, idx) => ({ 
                      ...q, 
                      id: q.id || `${section.name}-${Date.now()}-${idx}`,
                      section: section.name 
                    }));
                    
                    setState(prev => {
                      if (!prev || prev.isComplete) return prev;
                      // Filter out any potential duplicates by ID just in case
                      const existingIds = new Set(prev.questions.map(q => q.id));
                      const uniqueNew = processedMore.filter(q => !existingIds.has(q.id));
                      
                      if (uniqueNew.length === 0) return prev;

                      return {
                        ...prev,
                        questions: [...prev.questions, ...uniqueNew],
                        userAnswers: [...prev.userAnswers, ...Array(uniqueNew.length).fill(null)]
                      };
                    });
                    currentBatchFetched += batchSize;
                    await new Promise(resolve => setTimeout(resolve, 1500));
                  } catch (err) {
                    console.error(`Failed to fetch batch for ${section.name}:`, err);
                    await new Promise(resolve => setTimeout(resolve, 3000));
                  }
                }
              }
            } else {
              // Generic background generation
              const remainingCount = totalTargetCount - initialCount;
              let fetchedSoFar = 0;
              while (fetchedSoFar < remainingCount) {
                const batchSize = Math.min(5, remainingCount - fetchedSoFar);
                try {
                  const moreQuestions = await generateQuestions(targetTopic, prefs, batchSize, syllabus);
                  const processedMore = moreQuestions.map((q, idx) => ({
                    ...q,
                    id: q.id || `gen-${Date.now()}-${idx}`
                  }));

                  setState(prev => {
                    if (!prev || prev.isComplete) return prev;
                    const existingIds = new Set(prev.questions.map(q => q.id));
                    const uniqueNew = processedMore.filter(q => !existingIds.has(q.id));
                    
                    if (uniqueNew.length === 0) return prev;

                    return {
                      ...prev,
                      questions: [...prev.questions, ...uniqueNew],
                      userAnswers: [...prev.userAnswers, ...Array(uniqueNew.length).fill(null)]
                    };
                  });
                  fetchedSoFar += batchSize;
                  await new Promise(resolve => setTimeout(resolve, 1500));
                } catch (err) {
                  console.error("Background generation batch failed:", err);
                  await new Promise(resolve => setTimeout(resolve, 3000));
                }
              }
            }
          };
          
          fetchRemaining();
        }
      } catch (err) {
        console.error(err);
        setError(formatError(err));
        setLoading(false);
      }
    }
    loadQuestions();
  }, [topic, prefs, isMock, retryCount]);

  useEffect(() => {
    if (state && !state.isComplete) {
      timerRef.current = window.setInterval(() => {
        setTotalTimeLeft((prev) => {
          if (prev <= 1) { handleFinish(); return 0; }
          return prev - 1;
        });
      }, 1000);

      questionTimerRef.current = window.setInterval(() => {
        setQuestionSeconds(prev => {
          const next = prev + 1;
          if (next > 60) setIsTimeBlinking(true);
          return next;
        });
      }, 1000);
    }
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (questionTimerRef.current) window.clearInterval(questionTimerRef.current);
    };
  }, [state]);

  useEffect(() => {
    if (state && !state.touchedIndices.includes(state.currentIndex)) {
      setState(prev => prev ? {
        ...prev,
        touchedIndices: [...prev.touchedIndices, prev.currentIndex]
      } : null);
    }
    setQuestionSeconds(0);
    setIsTimeBlinking(false);
  }, [state?.currentIndex]);

  const sections = useMemo(() => {
    if (!state) return [];
    const uniqueSections = Array.from(new Set(state.questions.map(q => q.section || 'General')));
    return uniqueSections.map(name => ({
      name,
      startIndex: state.questions.findIndex(q => (q.section || 'General') === name)
    }));
  }, [state?.questions]);

  const handleFinish = () => {
    if (state) {
      const timeSpent = Math.max(1, Math.round((Date.now() - state.startTime) / 1000));
      onComplete(state.score, state.questions, state.userAnswers, intendedTotal, timeSpent);
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleAnswerSelect = (index: number) => {
    if (!state) return;
    if (state.userAnswers[state.currentIndex] !== null && !isMock) return;
    
    setState(prev => {
      if (!prev) return null;
      const newUserAnswers = [...prev.userAnswers];
      newUserAnswers[prev.currentIndex] = index;
      
      let newScore = 0;
      newUserAnswers.forEach((ans, idx) => {
        if (ans === prev.questions[idx].correctAnswer) newScore++;
      });
      
      return {
        ...prev,
        userAnswers: newUserAnswers,
        score: newScore
      };
    });
    
    if (!isMock) setShowExplanation(true);
  };

  const handleNext = () => {
    if (!state) return;
    setShowExplanation(false);
    if (state.currentIndex < state.questions.length - 1) {
      const nextIndex = state.currentIndex + 1;
      setState(prev => prev ? { ...prev, currentIndex: nextIndex } : null);
    } else {
      handleFinish();
    }
  };

  // Reset scroll position when question changes
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [state?.currentIndex]);

  const jumpToQuestion = (index: number) => {
    setState(prev => prev ? { ...prev, currentIndex: index } : null);
    setShowPalette(false);
    setShowSectionMenu(false);
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6">
        <div className="w-16 h-16 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
        <div className="text-center space-y-2">
          <h2 className="text-2xl font-bold text-gray-800">Generating Questions...</h2>
          <p className="text-gray-500">Retrieving official patterns and trends for {prefs.examType}.</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center space-y-8 animate-in fade-in duration-500">
        <div className="w-20 h-20 rounded-3xl bg-red-500 flex items-center justify-center shadow-2xl shadow-red-500/20">
          <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <div className="space-y-3 max-w-md">
          <h2 className="text-3xl font-black text-gray-900 tracking-tight">Generation Failed</h2>
          <p className="text-red-600 font-bold leading-relaxed whitespace-pre-line">{error}</p>
        </div>
        <div className="flex gap-4">
          <button 
            onClick={onCancel} 
            className="px-8 py-3 bg-gray-100 text-gray-600 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-gray-200 transition-all"
          >
            Go Back
          </button>
          <button 
            onClick={() => setRetryCount(c => c + 1)} 
            className="px-8 py-3 bg-indigo-600 text-white rounded-2xl font-black uppercase tracking-widest text-xs shadow-lg shadow-indigo-500/25 hover:scale-105 transition-all"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!state || state.questions.length === 0) {
    return (
      <div className="text-center py-12">
        <p className="text-red-500 mb-4 font-bold">No questions were generated. Please try again.</p>
        <button onClick={onCancel} className="bg-indigo-600 text-white px-6 py-2 rounded-xl font-bold">Back</button>
      </div>
    );
  }

  const currentQuestion = state.questions[state.currentIndex];

  if (!currentQuestion) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <div className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
        <p className="text-gray-500 font-bold">Loading question...</p>
      </div>
    );
  }
  const progress = ((state.currentIndex + 1) / state.questions.length) * 100;

  return (
    <div className="h-[calc(100vh-120px)] flex flex-col px-6 py-4 bg-white rounded-3xl shadow-2xl border border-gray-100 overflow-hidden relative">
      {/* Header */}
      <div className="flex justify-between items-center mb-3 h-10 shrink-0">
        <div className="flex items-center space-x-3">
          <button onClick={onCancel} className="p-1 hover:bg-gray-100 rounded-full">
            <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
          <div className="flex items-center gap-3">
            <div className="hidden md:block">
              <h2 className="text-xs font-bold text-gray-800 leading-none mb-1 truncate max-w-[150px]">{topic?.name || 'Mock Exam'}</h2>
              <div className="flex items-center space-x-2">
                <span className="text-[9px] font-bold text-indigo-600">Q {state.currentIndex + 1}/{state.questions.length}</span>
                <div className="h-0.5 w-16 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-indigo-500 transition-all" style={{ width: `${progress}%` }}></div>
                </div>
              </div>
            </div>

            {/* Section Switcher */}
            {isMock && sections.length > 1 && (
              <div className="relative">
                <button 
                  onClick={() => setShowSectionMenu(!showSectionMenu)}
                  className="flex items-center gap-2 px-3 py-1.5 bg-indigo-50 border border-indigo-100 rounded-xl text-indigo-700 text-[10px] font-black uppercase tracking-tight hover:bg-indigo-100 transition-all"
                >
                  <Layout className="w-3 h-3" />
                  {currentQuestion.section || 'General'}
                  <ChevronDown className={`w-3 h-3 transition-transform ${showSectionMenu ? 'rotate-180' : ''}`} />
                </button>
                <AnimatePresence>
                  {showSectionMenu && (
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="absolute top-full left-0 mt-2 w-48 bg-white border border-gray-100 rounded-2xl shadow-2xl z-50 overflow-hidden"
                    >
                      {sections.map((s, idx) => (
                        <button
                          key={idx}
                          onClick={() => jumpToQuestion(s.startIndex)}
                          className={`w-full text-left px-4 py-3 text-[10px] font-bold uppercase tracking-tight transition-colors flex items-center justify-between ${
                            (currentQuestion.section || 'General') === s.name ? 'bg-indigo-50 text-indigo-600' : 'text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          {s.name}
                          {(currentQuestion.section || 'General') === s.name && <CheckCircle2 className="w-3 h-3" />}
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>
        <div className="flex space-x-2 items-center">
          <AIStatus />
          
          <TimerDisplay 
            seconds={questionSeconds}
            totalSeconds={totalTimeLeft}
            isBlinking={isTimeBlinking}
            statusColor={getTimeStatusColor(questionSeconds)}
            formatTime={formatTime}
          />

          {/* Question Palette Toggle */}
          <button 
            onClick={() => setShowPalette(!showPalette)}
            className="p-2 bg-gray-50 border border-gray-100 rounded-xl text-gray-500 hover:bg-gray-100 transition-all"
            aria-label="Toggle Question Palette"
            title="Question Palette"
          >
            <Layout className="w-4 h-4" />
          </button>

          {state && state.questions.length < (isMock && syllabus?.totalQuestions ? Math.min(parseInt(syllabus.totalQuestions.match(/\d+/)?.[0] || "35", 10), 100) : (isMock ? 35 : 10)) && (
            <div className="flex items-center gap-1.5 bg-indigo-500/10 px-2 py-0.5 rounded-lg animate-pulse">
              <div className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce"></div>
              <span className="text-[8px] font-black uppercase tracking-widest text-indigo-400">Generating more...</span>
            </div>
          )}
        </div>
      </div>

      <QuestionPalette 
        isOpen={showPalette}
        onClose={() => setShowPalette(false)}
        questions={state.questions}
        currentIndex={state.currentIndex}
        userAnswers={state.userAnswers}
        touchedIndices={state.touchedIndices}
        onJump={jumpToQuestion}
      />

      {/* Scrollable Content Area */}
      <div 
        ref={scrollContainerRef}
        className="flex-grow overflow-y-auto pr-2 -mr-2 custom-scrollbar"
      >
        <QuestionCard 
          question={currentQuestion}
          userAnswer={state.userAnswers[state.currentIndex]}
          onAnswerSelect={handleAnswerSelect}
          showExplanation={showExplanation}
          isMock={isMock}
        />
      </div>

      {/* Footer */}
      <div className="mt-3 pt-3 border-t border-gray-100 flex justify-between items-center shrink-0">
        <div className="text-[7px] font-black text-gray-300 uppercase tracking-widest">{isMock ? 'Examination Mode' : 'Step Practice'}</div>
        <div className="flex space-x-2">
          {state.currentIndex > 0 && (
            <button 
              onClick={() => setState(prev => prev ? { ...prev, currentIndex: prev.currentIndex - 1 } : null)} 
              className="px-3 py-1.5 rounded-lg border border-gray-200 font-bold text-gray-600 text-[10px]"
              aria-label="Previous Question"
            >
              Previous
            </button>
          )}
          <button
            onClick={handleNext}
            disabled={state.userAnswers[state.currentIndex] === null}
            aria-label={state.currentIndex === state.questions.length - 1 ? "Finish Quiz" : "Next Question"}
            className={`px-5 py-2 rounded-lg font-bold text-white text-[10px] transition-all ${state.userAnswers[state.currentIndex] === null ? 'bg-gray-300' : 'bg-indigo-600 shadow-md hover:scale-105'}`}
          >
            {state.currentIndex === state.questions.length - 1 ? 'Finish' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Quiz;
