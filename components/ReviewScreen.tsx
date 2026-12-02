import React, { useRef, useState, useMemo, useEffect } from 'react';
import { savePdf } from '../lib/native';
import { Question, AttemptRecord } from '../types';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { AIStatus } from './AIStatus';
import { PretextText } from './ui/PretextText';
import { 
  CheckCircle2, 
  XCircle, 
  HelpCircle, 
  Clock, 
  TrendingUp, 
  TrendingDown, 
  Minus, 
  Trophy, 
  ChevronLeft, 
  ChevronRight, 
  Download, 
  ArrowLeft, 
  Filter, 
  Layers, 
  Sparkles, 
  List, 
  AlertCircle,
  BookOpen,
  FastForward,
  RotateCcw
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface ReviewScreenProps {
  questions: Question[];
  userAnswers: (number | null)[];
  score: number;
  total: number;
  timeSpentSeconds?: number;
  topicName?: string;
  examType?: string;
  attemptNumber?: number;
  previousBestPercentage?: number;
  previousAttemptPercentage?: number;
  onBack: () => void;
}

type FilterTab = 'all' | 'incorrect' | 'correct' | 'unanswered';
type ViewMode = 'stepped' | 'list';

const ReviewScreen: React.FC<ReviewScreenProps> = ({ 
  questions, 
  userAnswers, 
  score, 
  total, 
  timeSpentSeconds = 0,
  topicName,
  examType,
  attemptNumber,
  previousBestPercentage,
  previousAttemptPercentage,
  onBack 
}) => {
  const printRef = useRef<HTMLDivElement>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [selectedSection, setSelectedSection] = useState<string>('all');
  
  // Default to stepped view if questions >= 4 to keep clean, or user can toggle
  const [viewMode, setViewMode] = useState<ViewMode>(questions?.length >= 4 ? 'stepped' : 'stepped');

  // Metrics Calculations
  const accuracyPercentage = Math.round((score / total) * 100);

  const stats = useMemo(() => {
    let correct = 0;
    let incorrect = 0;
    let unanswered = 0;

    questions.forEach((q, idx) => {
      const userAns = userAnswers[idx];
      if (userAns === null || userAns === undefined) {
        unanswered++;
      } else if (userAns === q.correctAnswer) {
        correct++;
      } else {
        incorrect++;
      }
    });

    return { correct, incorrect, unanswered };
  }, [questions, userAnswers]);

  // Section list
  const sections = useMemo(() => {
    const list = Array.from(new Set(questions.map(q => q.section || 'General')));
    return list;
  }, [questions]);

  // Filtered Question Indices
  const filteredIndices = useMemo(() => {
    return questions.map((q, idx) => idx).filter(idx => {
      const q = questions[idx];
      const ans = userAnswers[idx];
      
      // Section check
      if (selectedSection !== 'all' && (q.section || 'General') !== selectedSection) {
        return false;
      }

      // Tab filter check
      if (filterTab === 'correct') {
        return ans !== null && ans !== undefined && ans === q.correctAnswer;
      }
      if (filterTab === 'incorrect') {
        return ans !== null && ans !== undefined && ans !== q.correctAnswer;
      }
      if (filterTab === 'unanswered') {
        return ans === null || ans === undefined;
      }
      return true;
    });
  }, [questions, userAnswers, filterTab, selectedSection]);

  // Ensure current step index is within filtered range
  useEffect(() => {
    if (filteredIndices.length > 0 && !filteredIndices.includes(currentStepIndex)) {
      setCurrentStepIndex(filteredIndices[0]);
    }
  }, [filteredIndices, currentStepIndex]);

  // Keyboard navigation for stepped mode
  useEffect(() => {
    if (viewMode !== 'stepped') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        handleNextStep();
      } else if (e.key === 'ArrowLeft') {
        handlePrevStep();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewMode, currentStepIndex, filteredIndices]);

  // Step navigation helpers
  const currentFilteredPos = filteredIndices.indexOf(currentStepIndex);
  const canGoPrev = currentFilteredPos > 0;
  const canGoNext = currentFilteredPos < filteredIndices.length - 1;

  const handlePrevStep = () => {
    if (canGoPrev) {
      setCurrentStepIndex(filteredIndices[currentFilteredPos - 1]);
    }
  };

  const handleNextStep = () => {
    if (canGoNext) {
      setCurrentStepIndex(filteredIndices[currentFilteredPos + 1]);
    }
  };

  // Jump to next mistake
  const handleJumpToNextMistake = () => {
    const incorrectIndices = questions.map((q, idx) => idx).filter(idx => {
      const ans = userAnswers[idx];
      return ans !== null && ans !== undefined && ans !== questions[idx].correctAnswer;
    });

    if (incorrectIndices.length === 0) return;

    const nextMistake = incorrectIndices.find(idx => idx > currentStepIndex);
    if (nextMistake !== undefined) {
      setCurrentStepIndex(nextMistake);
      if (filterTab !== 'all' && filterTab !== 'incorrect') {
        setFilterTab('all');
      }
    } else {
      // Loop back to first mistake
      setCurrentStepIndex(incorrectIndices[0]);
      if (filterTab !== 'all' && filterTab !== 'incorrect') {
        setFilterTab('all');
      }
    }
  };

  // Performance Trend Calculation
  const trendData = useMemo(() => {
    const currentAtt = attemptNumber || 1;
    if (currentAtt <= 1 || previousAttemptPercentage === undefined) {
      return {
        label: 'Baseline Set',
        subtext: `Attempt #1 • Initial performance benchmark`,
        type: 'initial' as const,
        diff: 0
      };
    }

    const diff = accuracyPercentage - previousAttemptPercentage;
    if (diff > 0) {
      return {
        label: `+${diff}% Improvement`,
        subtext: `vs Attempt #${currentAtt - 1} (${previousAttemptPercentage}%)`,
        type: 'improved' as const,
        diff
      };
    } else if (diff < 0) {
      return {
        label: `${diff}% vs Previous`,
        subtext: `Attempt #${currentAtt - 1} was ${previousAttemptPercentage}%`,
        type: 'declined' as const,
        diff
      };
    } else {
      return {
        label: 'Steady Performance',
        subtext: `Matched Attempt #${currentAtt - 1} (${previousAttemptPercentage}%)`,
        type: 'equal' as const,
        diff: 0
      };
    }
  }, [attemptNumber, accuracyPercentage, previousAttemptPercentage]);

  // Format time helper
  const formatTime = (secs: number) => {
    if (!secs || secs <= 0) return 'N/A';
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    if (m === 0) return `${s}s`;
    return `${m}m ${s > 0 ? `${s}s` : ''}`;
  };

  const avgTimePerQuestion = timeSpentSeconds > 0 && total > 0 
    ? Math.round(timeSpentSeconds / total) 
    : null;

  // Fallback high-reliability text-based PDF generator
  const generateTextFallbackPDF = async () => {
    try {
      const pdf = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: 'a4',
      });
      
      let y = 15;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(18);
      pdf.text('EduQuestAI Solutions & Explanations Report', 15, y);
      y += 8;
      
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(11);
      pdf.text(`Score: ${score} / ${total} (${accuracyPercentage}%) | Date: ${new Date().toLocaleDateString()}`, 15, y);
      y += 6;
      
      if (topicName || examType) {
        pdf.setFontSize(10);
        pdf.text(`Curriculum: ${examType || ''} ${topicName ? `- ${topicName}` : ''}`, 15, y);
        y += 6;
      }

      pdf.line(15, y, 195, y);
      y += 10;
      
      questions.forEach((q, idx) => {
        if (y > 265) {
          pdf.addPage();
          y = 15;
        }
        
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(11);
        
        const questionText = q.text || q.question || "Question";
        const textLines = pdf.splitTextToSize(`${idx + 1}. ${questionText}`, 180);
        pdf.text(textLines, 15, y);
        y += textLines.length * 5 + 3;
        
        const ansIdx = userAnswers[idx];
        
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(10);
        
        q.options.forEach((opt, optIdx) => {
          let suffix = '';
          if (optIdx === q.correctAnswer) suffix += ' (✓ Correct)';
          if (optIdx === ansIdx && optIdx !== q.correctAnswer) suffix += ' (✗ Your Response)';
          else if (optIdx === ansIdx) suffix += ' (Your Response)';
          
          const optLines = pdf.splitTextToSize(`${String.fromCharCode(65 + optIdx)}) ${opt}${suffix}`, 175);
          
          if (y > 265) {
            pdf.addPage();
            y = 15;
          }
          pdf.text(optLines, 20, y);
          y += optLines.length * 5 + 1;
        });
        
        if (q.explanation) {
          y += 2;
          if (y > 265) {
            pdf.addPage();
            y = 15;
          }
          pdf.setFont('helvetica', 'italic');
          const expLines = pdf.splitTextToSize(`Explanation: ${q.explanation}`, 175);
          pdf.text(expLines, 20, y);
          y += expLines.length * 5 + 4;
        }
        
        y += 4; // spacing between questions
      });
      
      await savePdf(pdf, `EduQuestAI_Solutions_Report_${Date.now()}.pdf`);
    } catch (fallbackError) {
      console.error('Text fallback PDF generation failed:', fallbackError);
      alert('Failed to generate PDF. Please use browser print (Ctrl+P / Cmd+P).');
    }
  };

  const handleDownloadPDF = async () => {
    if (!printRef.current) {
      await generateTextFallbackPDF();
      return;
    }
    setIsGenerating(true);
    try {
      window.scrollTo(0, 0);
      
      const canvas = await html2canvas(printRef.current, {
        scale: 1.5,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        windowWidth: printRef.current.scrollWidth || 1024,
        windowHeight: printRef.current.scrollHeight || 1000,
        allowTaint: false,
        imageTimeout: 10000
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.85);
      
      if (!imgData || imgData === 'data:,' || imgData.length < 100) {
        throw new Error('Canvas capture returned empty image data');
      }

      const pdf = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: 'a4',
        compress: true
      });

      const imgProps = pdf.getImageProperties(imgData);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
      
      let heightLeft = pdfHeight;
      let position = 0;
      const pageHeight = pdf.internal.pageSize.getHeight();

      pdf.addImage(imgData, 'JPEG', 0, position, pdfWidth, pdfHeight, undefined, 'FAST');
      heightLeft -= pageHeight;

      while (heightLeft > 0) {
        position = heightLeft - pdfHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'JPEG', 0, position, pdfWidth, pdfHeight, undefined, 'FAST');
        heightLeft -= pageHeight;
      }

      await savePdf(pdf, `EduQuestAI_Solutions_${Date.now()}.pdf`);
    } catch (error) {
      console.warn('Screenshot-based PDF failed, falling back to text PDF generator:', error);
      await generateTextFallbackPDF();
    } finally {
      setIsGenerating(false);
    }
  };

  if (!questions || questions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6 text-center">
        <div className="w-20 h-20 rounded-3xl bg-amber-100 flex items-center justify-center">
          <AlertCircle className="w-10 h-10 text-amber-600" />
        </div>
        <div className="space-y-2">
          <h2 className="text-2xl font-black text-gray-900">No Review Data Found</h2>
          <p className="text-gray-500 font-medium">We couldn't find any questions to review for this session.</p>
        </div>
        <button 
          onClick={onBack}
          className="bg-indigo-600 text-white px-8 py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all flex items-center gap-2 shadow-lg shadow-indigo-100"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Results</span>
        </button>
      </div>
    );
  }

  const currentQuestion = questions[currentStepIndex];
  const currentAnswer = userAnswers[currentStepIndex];
  const isCurrentCorrect = currentAnswer === currentQuestion?.correctAnswer;

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      
      {/* Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-gray-200/80 shadow-sm">
        <div className="flex items-center gap-3">
          <button 
            onClick={onBack}
            className="p-2.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-2xl transition-colors border border-slate-200/60"
            title="Return to Results"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-black text-gray-900 tracking-tight">Review & Solutions</h1>
              <span className="bg-indigo-50 text-indigo-700 text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-lg border border-indigo-100">
                Detailed Analysis
              </span>
            </div>
            <p className="text-xs text-gray-500 font-medium mt-0.5">
              {examType || 'Exam Paper'} {topicName ? `• ${topicName}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-end sm:self-auto">
          {/* View Mode Toggle */}
          <div className="bg-slate-100 p-1 rounded-2xl flex items-center border border-slate-200/60">
            <button
              onClick={() => setViewMode('stepped')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                viewMode === 'stepped'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Step-by-Step</span>
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                viewMode === 'list'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>All Questions</span>
            </button>
          </div>

          {/* Download PDF Button */}
          <button 
            onClick={handleDownloadPDF}
            disabled={isGenerating}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl font-bold text-xs uppercase tracking-wider transition-all shadow-sm ${
              isGenerating 
                ? 'bg-gray-100 text-gray-400 cursor-not-allowed' 
                : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-indigo-100 active:scale-95'
            }`}
          >
            {isGenerating ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                <span>Exporting...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>PDF Report</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* SUMMARY VIEW: KEY METRICS BANNER */}
      {/* ============================================================ */}
      <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 rounded-[2.5rem] p-6 md:p-8 text-white shadow-xl relative overflow-hidden border border-indigo-900/40">
        <div className="absolute top-0 right-0 w-80 h-80 bg-indigo-500/10 rounded-full -mr-40 -mt-40 blur-3xl pointer-events-none"></div>
        <div className="absolute bottom-0 left-0 w-60 h-60 bg-blue-500/10 rounded-full -ml-30 -mb-30 blur-2xl pointer-events-none"></div>

        <div className="relative z-10 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-white/10">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-indigo-300 text-[10px] font-black uppercase tracking-widest border border-white/10 mb-2">
                <Sparkles className="w-3 h-3 text-indigo-400" />
                <span>Session Summary Report</span>
              </div>
              <h2 className="text-2xl md:text-3xl font-black tracking-tight text-white">
                Comprehensive Performance Breakdown
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {stats.incorrect > 0 && (
                <button
                  onClick={handleJumpToNextMistake}
                  className="bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/30 px-3.5 py-2 rounded-2xl text-xs font-bold flex items-center gap-2 transition-all active:scale-95"
                >
                  <FastForward className="w-3.5 h-3.5 text-red-400" />
                  <span>Review {stats.incorrect} {stats.incorrect === 1 ? 'Mistake' : 'Mistakes'}</span>
                </button>
              )}
            </div>
          </div>

          {/* 4 Metric Cards Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
            
            {/* 1. Accuracy Percentage */}
            <div className="bg-white/5 backdrop-blur-md border border-white/10 p-4 md:p-5 rounded-2xl space-y-2">
              <div className="flex items-center justify-between text-indigo-300">
                <span className="text-[10px] font-black uppercase tracking-widest">Accuracy</span>
                <Trophy className="w-4 h-4 text-amber-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl md:text-4xl font-black text-white">{accuracyPercentage}%</span>
                <span className="text-xs text-indigo-200 font-bold">({score}/{total})</span>
              </div>
              <div className="w-full bg-white/10 h-1.5 rounded-full overflow-hidden">
                <div 
                  className={`h-full rounded-full transition-all duration-700 ${
                    accuracyPercentage >= 80 ? 'bg-emerald-400' : accuracyPercentage >= 50 ? 'bg-indigo-400' : 'bg-rose-400'
                  }`}
                  style={{ width: `${accuracyPercentage}%` }}
                ></div>
              </div>
            </div>

            {/* 2. Questions Breakdown */}
            <div className="bg-white/5 backdrop-blur-md border border-white/10 p-4 md:p-5 rounded-2xl space-y-2">
              <div className="flex items-center justify-between text-indigo-300">
                <span className="text-[10px] font-black uppercase tracking-widest">Responses</span>
                <BookOpen className="w-4 h-4 text-indigo-400" />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <div className="flex items-center gap-1 text-xs font-bold text-emerald-300 bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/20">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  <span>{stats.correct}</span>
                </div>
                <div className="flex items-center gap-1 text-xs font-bold text-rose-300 bg-rose-500/10 px-2 py-1 rounded-lg border border-rose-500/20">
                  <XCircle className="w-3 h-3 text-rose-400" />
                  <span>{stats.incorrect}</span>
                </div>
                {stats.unanswered > 0 && (
                  <div className="flex items-center gap-1 text-xs font-bold text-slate-300 bg-slate-500/10 px-2 py-1 rounded-lg border border-slate-500/20">
                    <HelpCircle className="w-3 h-3 text-slate-400" />
                    <span>{stats.unanswered}</span>
                  </div>
                )}
              </div>
              <p className="text-[10px] text-indigo-200 font-medium">
                {stats.correct === total ? 'All questions answered correctly!' : `${stats.incorrect} needs conceptual revision`}
              </p>
            </div>

            {/* 3. Total Time & Pace */}
            <div className="bg-white/5 backdrop-blur-md border border-white/10 p-4 md:p-5 rounded-2xl space-y-2">
              <div className="flex items-center justify-between text-indigo-300">
                <span className="text-[10px] font-black uppercase tracking-widest">Time Spent</span>
                <Clock className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl md:text-3xl font-black text-white">
                  {timeSpentSeconds > 0 ? formatTime(timeSpentSeconds) : 'Paced'}
                </span>
              </div>
              <p className="text-[10px] text-indigo-200 font-medium">
                {avgTimePerQuestion ? `Avg ~${avgTimePerQuestion}s / question` : 'Standard exam timing'}
              </p>
            </div>

            {/* 4. Performance Trend Across Attempts */}
            <div className="bg-white/5 backdrop-blur-md border border-white/10 p-4 md:p-5 rounded-2xl space-y-2">
              <div className="flex items-center justify-between text-indigo-300">
                <span className="text-[10px] font-black uppercase tracking-widest">Attempt Trend</span>
                {trendData.type === 'improved' ? (
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                ) : trendData.type === 'declined' ? (
                  <TrendingDown className="w-4 h-4 text-rose-400" />
                ) : (
                  <Minus className="w-4 h-4 text-indigo-400" />
                )}
              </div>
              <div className="flex items-baseline gap-1">
                <span className={`text-base md:text-lg font-black ${
                  trendData.type === 'improved' ? 'text-emerald-300' : trendData.type === 'declined' ? 'text-rose-300' : 'text-white'
                }`}>
                  {trendData.label}
                </span>
              </div>
              <p className="text-[10px] text-indigo-200 font-medium line-clamp-1">
                {previousBestPercentage ? `Best: ${previousBestPercentage}% • ` : ''}{trendData.subtext}
              </p>
            </div>

          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* TABBED FILTERS & SECTION SWITCHER */}
      {/* ============================================================ */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-gray-200/80 shadow-sm">
        
        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setFilterTab('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              filterTab === 'all'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <span>All Questions</span>
            <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${filterTab === 'all' ? 'bg-white/20' : 'bg-slate-200'}`}>
              {total}
            </span>
          </button>

          <button
            onClick={() => setFilterTab('incorrect')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              filterTab === 'incorrect'
                ? 'bg-rose-600 text-white shadow-sm shadow-rose-200'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            <XCircle className="w-3.5 h-3.5" />
            <span>Incorrect</span>
            <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${filterTab === 'incorrect' ? 'bg-white/20' : 'bg-rose-200/80'}`}>
              {stats.incorrect}
            </span>
          </button>

          <button
            onClick={() => setFilterTab('correct')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              filterTab === 'correct'
                ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-200'
                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Correct</span>
            <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${filterTab === 'correct' ? 'bg-white/20' : 'bg-emerald-200/80'}`}>
              {stats.correct}
            </span>
          </button>

          {stats.unanswered > 0 && (
            <button
              onClick={() => setFilterTab('unanswered')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                filterTab === 'unanswered'
                  ? 'bg-slate-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Unanswered</span>
              <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${filterTab === 'unanswered' ? 'bg-white/20' : 'bg-slate-200'}`}>
                {stats.unanswered}
              </span>
            </button>
          )}
        </div>

        {/* Section Filter (if multiple sections exist) */}
        {sections.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-400">Section:</span>
            <select
              value={selectedSection}
              onChange={(e) => setSelectedSection(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs font-bold text-slate-700 focus:outline-none focus:border-indigo-500"
            >
              <option value="all">All Sections ({sections.length})</option>
              {sections.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* STEPPED NAVIGATION MODE (FOCUSED 1-QUESTION VIEW) */}
      {/* ============================================================ */}
      {viewMode === 'stepped' && (
        <div className="space-y-4">
          
          {/* Question Stepper Strip (Pills Palette) */}
          <div className="bg-white p-4 rounded-3xl border border-gray-200/80 shadow-sm space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 px-1">
              <span>Question Palette ({filteredIndices.length} {filterTab !== 'all' ? filterTab : ''} questions)</span>
              <span>Showing Q{currentStepIndex + 1} of {total}</span>
            </div>

            <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto p-1 custom-scrollbar">
              {questions.map((q, idx) => {
                const userAns = userAnswers[idx];
                const isCorrect = userAns === q.correctAnswer;
                const isAnswered = userAns !== null && userAns !== undefined;
                const isSelected = idx === currentStepIndex;
                const isMatchingFilter = filteredIndices.includes(idx);

                if (!isMatchingFilter) {
                  return (
                    <button
                      key={q.id || idx}
                      onClick={() => {
                        setFilterTab('all');
                        setSelectedSection('all');
                        setCurrentStepIndex(idx);
                      }}
                      className="w-8 h-8 rounded-xl text-xs font-bold opacity-30 bg-slate-100 text-slate-400 hover:opacity-100 transition-opacity"
                      title={`Q${idx + 1} (Filtered out by current tab)`}
                    >
                      {idx + 1}
                    </button>
                  );
                }

                let btnStyle = "w-8 h-8 rounded-xl text-xs font-bold flex items-center justify-center transition-all ";
                if (isSelected) {
                  btnStyle += "ring-2 ring-indigo-600 ring-offset-2 scale-110 shadow-md ";
                }

                if (!isAnswered) {
                  btnStyle += isSelected ? "bg-slate-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200";
                } else if (isCorrect) {
                  btnStyle += isSelected ? "bg-emerald-600 text-white" : "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100";
                } else {
                  btnStyle += isSelected ? "bg-rose-600 text-white" : "bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100";
                }

                return (
                  <button
                    key={q.id || idx}
                    onClick={() => setCurrentStepIndex(idx)}
                    className={btnStyle}
                    title={`Question ${idx + 1}: ${isAnswered ? (isCorrect ? 'Correct' : 'Incorrect') : 'Unanswered'}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stepped Single Question View */}
          {currentQuestion && (
            <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-gray-200/80 space-y-6 animate-in fade-in duration-300">
              
              {/* Question Meta & Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
                <div className="flex items-center gap-3">
                  <span className="bg-indigo-600 text-white w-9 h-9 rounded-xl flex items-center justify-center font-black text-sm shadow-md shadow-indigo-100">
                    {currentStepIndex + 1}
                  </span>
                  <div>
                    <span className="text-xs font-black uppercase tracking-wider text-slate-400">
                      {currentQuestion.section || 'General Section'}
                    </span>
                    <div className="text-[11px] font-bold text-indigo-600">
                      Difficulty: {currentQuestion.difficulty || 'Standard'}
                    </div>
                  </div>
                </div>

                {/* Status Badge */}
                {currentAnswer !== null && currentAnswer !== undefined ? (
                  isCurrentCorrect ? (
                    <div className="flex items-center gap-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 px-3.5 py-1.5 rounded-full text-xs font-black uppercase tracking-wider">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>Correct (+1)</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 bg-rose-50 text-rose-700 border border-rose-200 px-3.5 py-1.5 rounded-full text-xs font-black uppercase tracking-wider">
                      <XCircle className="w-4 h-4 text-rose-600" />
                      <span>Incorrect (0)</span>
                    </div>
                  )
                ) : (
                  <div className="flex items-center gap-1.5 bg-slate-100 text-slate-700 border border-slate-200 px-3.5 py-1.5 rounded-full text-xs font-black uppercase tracking-wider">
                    <HelpCircle className="w-4 h-4 text-slate-500" />
                    <span>Unanswered</span>
                  </div>
                )}
              </div>

              {/* Question Text */}
              <h3 className="text-lg md:text-xl font-bold text-gray-900 leading-relaxed">
                <PretextText 
                  text={currentQuestion.text || currentQuestion.question || "Question text not available."} 
                  font="bold 20px Inter" 
                />
              </h3>

              {/* Question Image if present */}
              {currentQuestion.imageUrl && (
                <div className="w-full max-w-md rounded-2xl overflow-hidden border border-gray-200 shadow-sm mx-auto">
                  <img 
                    src={currentQuestion.imageUrl} 
                    alt="Question visual" 
                    className="w-full h-auto object-contain bg-slate-50"
                    referrerPolicy="no-referrer"
                  />
                </div>
              )}

              {/* Answer Options Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                {currentQuestion.options.map((option, optIdx) => {
                  const isThisCorrect = optIdx === currentQuestion.correctAnswer;
                  const isThisUserSelected = optIdx === currentAnswer;

                  let optionCardStyle = "p-4 rounded-2xl border-2 flex items-start gap-3 transition-all ";
                  let badgeStyle = "w-6 h-6 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ";

                  if (isThisCorrect) {
                    optionCardStyle += "border-emerald-500 bg-emerald-50/80 text-emerald-950 font-semibold shadow-sm";
                    badgeStyle += "bg-emerald-600 text-white";
                  } else if (isThisUserSelected && !isCurrentCorrect) {
                    optionCardStyle += "border-rose-500 bg-rose-50/80 text-rose-950 font-semibold shadow-sm";
                    badgeStyle += "bg-rose-600 text-white";
                  } else {
                    optionCardStyle += "border-slate-100 bg-slate-50 text-slate-600";
                    badgeStyle += "bg-slate-200 text-slate-500";
                  }

                  return (
                    <div key={optIdx} className={optionCardStyle}>
                      <span className={badgeStyle}>
                        {String.fromCharCode(65 + optIdx)}
                      </span>
                      <div className="flex-1 text-sm leading-snug">
                        <PretextText text={option} font="500 14px Inter" />
                        {isThisCorrect && (
                          <span className="block text-[10px] font-black uppercase tracking-wider text-emerald-700 mt-1">
                            ✓ Correct Answer
                          </span>
                        )}
                        {isThisUserSelected && !isThisCorrect && (
                          <span className="block text-[10px] font-black uppercase tracking-wider text-rose-700 mt-1">
                            ✗ Your Answer
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Explanation Card */}
              <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-5 space-y-2">
                <div className="flex items-center gap-2 text-amber-900 text-xs font-black uppercase tracking-widest">
                  <BookOpen className="w-4 h-4 text-amber-600" />
                  <span>Detailed Solution & Logic</span>
                </div>
                <div className="text-amber-900/90 text-sm leading-relaxed">
                  <PretextText text={currentQuestion.explanation || "No explanation provided."} font="14px Inter" />
                </div>
              </div>

              {/* Stepper Navigation Footer */}
              <div className="flex items-center justify-between pt-4 border-t border-gray-100">
                <button
                  onClick={handlePrevStep}
                  disabled={!canGoPrev}
                  className={`px-4 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 transition-all ${
                    canGoPrev 
                      ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' 
                      : 'bg-slate-50 text-slate-300 cursor-not-allowed'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Previous</span>
                </button>

                <span className="text-xs font-bold text-slate-400">
                  {currentFilteredPos + 1} of {filteredIndices.length} {filterTab !== 'all' ? `in ${filterTab}` : ''}
                </span>

                <button
                  onClick={handleNextStep}
                  disabled={!canGoNext}
                  className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 transition-all ${
                    canGoNext 
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-100' 
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <span>Next Question</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* ALL QUESTIONS LIST VIEW (CONTINUOUS PAPER LAYOUT) */}
      {/* ============================================================ */}
      {viewMode === 'list' && (
        <div className="space-y-6">
          {filteredIndices.map(idx => {
            const q = questions[idx];
            const userAnswer = userAnswers[idx];
            const isCorrect = userAnswer === q.correctAnswer;
            
            return (
              <div key={q.id || idx} className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-gray-200/80 space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <span className="bg-indigo-50 text-indigo-700 w-8 h-8 rounded-xl flex items-center justify-center font-black text-sm shrink-0 border border-indigo-100">
                      {idx + 1}
                    </span>
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                        {q.section || 'General'}
                      </span>
                      <h3 className="text-lg font-bold text-gray-900 leading-snug">
                        <PretextText text={q.text || q.question || "Question text not available."} font="bold 18px Inter" />
                      </h3>
                    </div>
                  </div>

                  {userAnswer !== null && userAnswer !== undefined ? (
                    isCorrect ? (
                      <span className="bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">
                        Correct
                      </span>
                    ) : (
                      <span className="bg-rose-100 text-rose-800 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">
                        Incorrect
                      </span>
                    )
                  ) : (
                    <span className="bg-gray-100 text-gray-700 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">
                      Unanswered
                    </span>
                  )}
                </div>

                {q.imageUrl && (
                  <div className="w-full max-w-md rounded-2xl overflow-hidden border border-gray-100 shadow-sm">
                    <img 
                      src={q.imageUrl} 
                      alt="Question visual" 
                      className="w-full h-auto object-contain bg-gray-50"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {q.options.map((option, optIdx) => {
                    let style = "p-3.5 rounded-xl border-2 flex items-center gap-3 ";
                    if (optIdx === q.correctAnswer) {
                      style += "border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold";
                    } else if (optIdx === userAnswer && !isCorrect) {
                      style += "border-rose-500 bg-rose-50 text-rose-900 font-semibold";
                    } else {
                      style += "border-gray-100 bg-gray-50 text-gray-600";
                    }

                    return (
                      <div key={optIdx} className={style}>
                        <span className={`w-6 h-6 rounded flex items-center justify-center font-bold text-xs ${
                          optIdx === q.correctAnswer ? 'bg-emerald-600 text-white' : 
                          (optIdx === userAnswer ? 'bg-rose-600 text-white' : 'bg-gray-200 text-gray-400')
                        }`}>
                          {String.fromCharCode(65 + optIdx)}
                        </span>
                        <span className="font-medium text-sm">
                          <PretextText text={option} font="500 14px Inter" />
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="bg-amber-50/80 rounded-2xl p-4 border-l-4 border-amber-400">
                  <p className="text-amber-900 font-bold text-xs uppercase mb-1">Explanation:</p>
                  <div className="text-amber-800 text-sm">
                    <PretextText text={q.explanation || ""} font="14px Inter" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Bottom Action Return Button */}
      <div className="flex justify-center pt-6">
        <button 
          onClick={onBack}
          className="bg-indigo-600 text-white px-10 py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-indigo-700 shadow-xl shadow-indigo-100 hover:-translate-y-0.5 active:scale-95 transition-all flex items-center gap-2"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Return to Results Dashboard</span>
        </button>
      </div>

      {/* ============================================================ */}
      {/* HIDDEN PRINT CONTAINER (ALWAYS CONTAINS ALL QUESTIONS FOR PDF) */}
      {/* ============================================================ */}
      <div className="absolute left-[-9999px] top-0 overflow-hidden" aria-hidden="true">
        <div ref={printRef} className="w-[800px] bg-white p-8 space-y-6 text-gray-900">
          <div className="flex justify-between items-end border-b-2 border-indigo-600 pb-4 mb-6">
            <div>
              <h1 className="text-3xl font-black text-indigo-700 tracking-tight">EduQuestAI Solutions Report</h1>
              <p className="text-xs text-gray-500 font-bold mt-1">
                {examType || 'Exam Paper'} {topicName ? `• ${topicName}` : ''}
              </p>
            </div>
            <div className="text-right">
              <span className="text-lg font-black text-indigo-600">{score} / {total} ({accuracyPercentage}%)</span>
              <p className="text-[10px] text-gray-400 uppercase tracking-widest mt-0.5">
                Generated {new Date().toLocaleDateString()}
              </p>
            </div>
          </div>

          {questions.map((q, idx) => {
            const userAnswer = userAnswers[idx];
            const isCorrect = userAnswer === q.correctAnswer;
            
            return (
              <div key={q.id || idx} className="p-4 border border-gray-200 rounded-2xl space-y-3 bg-white">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-2">
                    <span className="font-bold text-indigo-600 text-sm">{idx + 1}.</span>
                    <h3 className="text-sm font-bold text-gray-900 leading-snug">
                      {q.text || q.question || ""}
                    </h3>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    userAnswer === null ? 'bg-gray-100 text-gray-600' : isCorrect ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                  }`}>
                    {userAnswer === null ? 'Unanswered' : isCorrect ? 'Correct' : 'Incorrect'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  {q.options.map((option, optIdx) => (
                    <div 
                      key={optIdx} 
                      className={`p-2 rounded-lg border ${
                        optIdx === q.correctAnswer ? 'border-green-500 bg-green-50 text-green-900 font-bold' :
                        optIdx === userAnswer ? 'border-red-500 bg-red-50 text-red-900' : 'border-gray-100 bg-gray-50 text-gray-700'
                      }`}
                    >
                      {String.fromCharCode(65 + optIdx)}) {option}
                    </div>
                  ))}
                </div>

                {q.explanation && (
                  <div className="p-2.5 bg-amber-50 border-l-2 border-amber-400 text-xs text-amber-900 rounded">
                    <span className="font-bold">Explanation: </span>{q.explanation}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

    </div>
  );
};

export default ReviewScreen;
