
import React, { useState, useEffect } from 'react';
import { SyllabusData } from '../types';
import { calculatePercentile } from '../services/scoringUtils';
import { getPercentile } from '../firebase';
import { SocialShareModal } from './SocialShareModal';
import { ExamInsights, ResultActions, ResultHero, ScoreTiles } from './result/ResultCards';

interface ResultScreenProps {
  score: number;
  total: number;
  syllabus?: SyllabusData | null;
  /** Answered but wrong, for negative marking (mock tests only). */
  wrong?: number;
  examType?: string;
  topicName?: string;
  subject?: string;
  onRestart: () => void;
  onGoHome: () => void;
  onReview: () => void;
  /** Streak, XP and badges from this session (study plan). */
  extra?: React.ReactNode;
}

const ResultScreen: React.FC<ResultScreenProps> = ({ 
  score, 
  total, 
  syllabus, 
  wrong,
  examType, 
  topicName,
  subject,
  onRestart, 
  onGoHome, 
  onReview,
  extra
}) => {
  const [percentile, setPercentile] = useState<number>(0);
  const [loadingPercentile, setLoadingPercentile] = useState(true);
  /** True when the percentile comes from this score alone, not from other students' scores. */
  const [estimated, setEstimated] = useState(!examType);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const percentage = total > 0 ? (score / total) * 100 : 0;

  useEffect(() => {
    async function fetchRanking() {
      setLoadingPercentile(true);
      try {
        if (examType) {
          const p = await getPercentile(examType, percentage);
          setPercentile(p);
          setEstimated(false);
        } else {
          setPercentile(calculatePercentile(percentage));
        }
      } catch (err) {
        console.warn("Ranking not available, showing an estimate:", err);
        setEstimated(true);
        setPercentile(calculatePercentile(percentage));
      } finally {
        setLoadingPercentile(false);
      }
    }
    fetchRanking();
  }, [examType, percentage]);
  
  return (
    <div className="mx-auto w-full min-w-0 max-w-4xl space-y-6 py-4 sm:space-y-8 sm:py-8">
      <ResultHero percentage={percentage} topicName={topicName} />
      {extra}

      <div className="grid min-w-0 gap-4 sm:gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <ScoreTiles
          score={score}
          total={total}
          percentage={percentage}
          percentile={loadingPercentile ? null : percentile}
          percentileLabel={!estimated ? 'Global percentile' : 'Est. percentile'}
          marks={syllabus?.marking && wrong !== undefined ? {
            scored: score * syllabus.marking.correct - wrong * syllabus.marking.wrong,
            max: total * syllabus.marking.correct,
            ...syllabus.marking,
          } : undefined}
        />
        {syllabus && <ExamInsights syllabus={syllabus} />}
      </div>

      <ResultActions onReview={onReview} onRestart={onRestart} onShare={() => setIsShareModalOpen(true)} onGoHome={onGoHome} />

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
