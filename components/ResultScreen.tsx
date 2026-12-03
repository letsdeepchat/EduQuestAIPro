
import React, { useState, useEffect } from 'react';
import { SyllabusData } from '../types';
import { calculatePercentile } from '../services/scoringUtils';
import { getPercentile } from '../firebase';
import { PretextText } from './ui/PretextText';
import { SocialShareModal } from './SocialShareModal';
import { Share2, Sparkles, Award } from 'lucide-react';

interface ResultScreenProps {
  score: number;
  total: number;
  syllabus?: SyllabusData | null;
  examType?: string;
  topicName?: string;
  subject?: string;
  onRestart: () => void;
  onGoHome: () => void;
  onReview: () => void;
}

const ResultScreen: React.FC<ResultScreenProps> = ({ 
  score, 
  total, 
  syllabus, 
  examType, 
  topicName,
  subject,
  onRestart, 
  onGoHome, 
  onReview 
}) => {
  const [percentile, setPercentile] = useState<number>(0);
  const [loadingPercentile, setLoadingPercentile] = useState(true);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const percentage = (score / total) * 100;

  useEffect(() => {
    async function fetchRanking() {
      setLoadingPercentile(true);
      try {
        if (examType) {
          const p = await getPercentile(examType, percentage);
          setPercentile(p);
        } else {
          setPercentile(calculatePercentile(percentage));
        }
      } catch (err) {
        console.error("Failed to fetch percentile:", err);
        setPercentile(calculatePercentile(percentage));
      } finally {
        setLoadingPercentile(false);
      }
    }
    fetchRanking();
  }, [examType, percentage]);
  
  let message = "";
  let emoji = "";
  if (percentage === 100) { message = "Perfect Score! You're a Wizard!"; emoji = "🏆"; }
  else if (percentage >= 80) { message = "Excellent Job! Almost there!"; emoji = "🌟"; }
  else if (percentage >= 50) { message = "Good Effort! Keep practicing."; emoji = "💪"; }
  else { message = "Keep learning! You'll get better."; emoji = "📚"; }

  return (
    <div className="max-w-4xl mx-auto text-center space-y-12 py-10">
      <div className="space-y-4">
        <div className="text-7xl mb-4">{emoji}</div>
        <h1 className="text-4xl font-black text-gray-900 tracking-tight">{message}</h1>
        <p className="text-gray-500 text-lg font-medium">You completed the assessment successfully.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 bg-white rounded-[3rem] p-10 shadow-2xl border border-gray-100 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="text-center p-6 bg-indigo-50 rounded-[2rem] border border-indigo-100">
              <div className="text-4xl font-black text-indigo-600">{score}/{total}</div>
              <div className="text-[10px] font-black text-indigo-400 uppercase tracking-widest mt-2">Score</div>
            </div>
            <div className="text-center p-6 bg-purple-50 rounded-[2rem] border border-purple-100">
              <div className="text-4xl font-black text-purple-600">{Math.round(percentage)}%</div>
              <div className="text-[10px] font-black text-purple-400 uppercase tracking-widest mt-2">Accuracy</div>
            </div>
            <div className="text-center p-6 bg-emerald-50 rounded-[2rem] border border-emerald-100">
              <div className="text-4xl font-black text-emerald-600">
                {loadingPercentile ? (
                  <div className="w-8 h-8 border-4 border-emerald-200 border-t-emerald-600 rounded-full animate-spin mx-auto"></div>
                ) : (
                  percentile.toFixed(1)
                )}
              </div>
              <div className="text-[10px] font-black text-emerald-400 uppercase tracking-widest mt-2">
                {examType ? 'Global Percentile' : 'Est. Percentile'}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex justify-between text-[10px] font-black uppercase tracking-widest text-gray-400 px-2">
              <span>Progress</span>
              <span>{Math.round(percentage)}%</span>
            </div>
            <div className="w-full bg-gray-100 h-6 rounded-full overflow-hidden border-4 border-white shadow-inner">
              <div 
                className="bg-gradient-to-r from-indigo-500 to-purple-600 h-full rounded-full transition-all duration-1000" 
                style={{ width: `${percentage}%` }}
              ></div>
            </div>
          </div>
        </div>

        {syllabus && (
          <div className="bg-gradient-to-br from-indigo-600 to-indigo-900 rounded-[2rem] p-6 sm:p-8 text-white shadow-lg space-y-6 text-left relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/10 rounded-full -mr-16 -mt-16 blur-2xl"></div>
            <h3 className="text-lg font-black uppercase tracking-widest text-indigo-400 border-b border-white/10 pb-4">Exam Insights</h3>
            
            <div className="space-y-6">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">Total Questions</p>
                <div className="text-sm font-bold text-indigo-100">
                  <PretextText text={syllabus.totalQuestions || 'N/A'} font="bold 14px Inter" />
                </div>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">Negative Marking</p>
                <div className="text-sm font-bold text-indigo-100">
                  <PretextText text={syllabus.negativeMarking || 'N/A'} font="bold 14px Inter" />
                </div>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">Expected Cutoff</p>
                <div className="text-sm font-bold text-indigo-100">
                  <PretextText text={syllabus.cutoff || 'N/A'} font="bold 14px Inter" />
                </div>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">Rank & Percentile Analysis</p>
                <div className="text-[11px] font-medium leading-relaxed text-gray-300 italic">
                  <PretextText text={syllabus.rankAnalysis || 'N/A'} font="italic 11px Inter" />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-4 justify-center items-center">
        <button 
          onClick={() => setIsShareModalOpen(true)}
          className="bg-gradient-to-r from-violet-600 via-indigo-600 to-purple-600 text-white px-10 py-5 rounded-[2rem] font-black text-lg hover:from-violet-700 hover:to-purple-700 transition-all shadow-xl shadow-indigo-500/25 hover:-translate-y-1 active:scale-95 flex items-center gap-3 group"
        >
          <Share2 className="w-5 h-5 group-hover:rotate-12 transition-transform" />
          <span>Share Achievement</span>
        </button>

        <button 
          onClick={onRestart}
          className="bg-indigo-600 text-white px-10 py-5 rounded-[2rem] font-black text-lg hover:bg-indigo-700 transition-all shadow-xl hover:-translate-y-1 active:scale-95"
        >
          Try Again
        </button>
        <button 
          onClick={onReview}
          className="bg-amber-500 text-white px-10 py-5 rounded-[2rem] font-black text-lg hover:bg-amber-600 transition-all shadow-xl hover:-translate-y-1 active:scale-95"
        >
          Review Questions
        </button>
        <button 
          onClick={onGoHome}
          className="bg-white text-gray-700 border-2 border-gray-100 px-10 py-5 rounded-[2rem] font-black text-lg hover:bg-gray-50 transition-all hover:border-gray-200"
        >
          Back to Dashboard
        </button>
      </div>

      {/* Social Card Share Modal */}
      <SocialShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        data={{
          score,
          total,
          percentage,
          examType,
          topicName,
          subject,
          percentile: loadingPercentile ? undefined : percentile
        }}
      />
    </div>
  );
};

export default ResultScreen;
