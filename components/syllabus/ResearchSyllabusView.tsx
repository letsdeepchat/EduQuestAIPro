import React, { Suspense, lazy, memo, useEffect, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { SyllabusData, Topic, TopicProgress, UserPreferences } from '../../types';
import { NotificationReminder } from '../NotificationReminder';
import { Card, CardTitle, ExamOverviewCard, ExamPatternCard, MarksBreakdownCard, SourcesCard, StudyPlanCard } from './SyllabusCards';
import { SectionModuleList } from './SectionModuleList';

// The chart library is large; load it only once there is progress to chart.
const MasteryProgressChart = lazy(() => import('../MasteryProgressChart').then(m => ({ default: m.MasteryProgressChart })));

interface ResearchSyllabusViewProps {
  /** null while research is running: the same layout is shown with placeholders. */
  syllabus: SyllabusData | null;
  prefs: UserPreferences;
  topicProgress?: TopicProgress[];
  researchedAt?: number;
  onStartPractice?: (topic: Topic) => void;
  onStartMock?: () => void;
  onStartInterview?: () => void;
  onOpenHistory?: () => void;
  onRefresh?: () => void;
}

const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;

const ResearchStatus = () => {
  const [s, setS] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const id = window.setInterval(() => setS(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);
  return <>{s < 20 ? 'Researching the official syllabus' : 'Still researching, checking official sources'}… {s}s</>;
};

/**
 * The syllabus screen, built from fixed cards. The AI only supplies data
 * (normalised by services/syllabus.ts), so the page appears at once: while
 * research runs, the same cards show placeholders, then fill in place.
 */
export const ResearchSyllabusView = memo(({ syllabus, prefs, topicProgress = [], researchedAt, onStartPractice, onStartMock, onStartInterview, onOpenHistory, onRefresh }: ResearchSyllabusViewProps) => {
  const mastery = useMemo(() => new Map(topicProgress.map(p => [p.topicId, p.masteryLevel])), [topicProgress]);

  const reviewTopics = useMemo(() => {
    if (!syllabus) return [];
    const now = Date.now();
    const byId = new Map(topicProgress.map(p => [p.topicId, p]));
    return syllabus.sections.flatMap(s => s.topics).filter(t => {
      const p = byId.get(t.id);
      return !!p && ((p.masteryLevel >= 80 && now - p.lastPracticed > THREE_DAYS) || p.masteryLevel < 50);
    }).slice(0, 3);
  }, [syllabus, topicProgress]);

  const examLabel = [prefs.examType, prefs.className, prefs.state, prefs.subject].filter(Boolean).join(' · ');

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3 pb-10 sm:space-y-4" aria-busy={!syllabus}>
      <ExamOverviewCard
        syllabus={syllabus}
        examLabel={examLabel}
        status={syllabus ? undefined : <ResearchStatus />}
        onStartMock={onStartMock}
        onStartInterview={onStartInterview}
        onOpenHistory={onOpenHistory}
        onRefresh={onRefresh}
        showInterview={!!syllabus && (syllabus.hasInterview || prefs.className === 'Interview Practice')}
        researchedAt={researchedAt}
      />

      {syllabus && (
        <NotificationReminder syllabus={syllabus} topicProgress={topicProgress} onStartPractice={onStartPractice || (() => {})} />
      )}

      {reviewTopics.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/60">
          <CardTitle icon={RotateCcw}>Review today</CardTitle>
          <ul className="space-y-2">
            {reviewTopics.map(t => (
              <li key={t.id} className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-slate-900">{t.name}</span>
                  <span className="text-[12px] text-amber-700">{Math.round(mastery.get(t.id) || 0)}% mastery</span>
                </span>
                <button type="button" onClick={() => onStartPractice?.(t)} className="h-10 shrink-0 rounded-xl bg-amber-500 px-3.5 text-[13px] font-semibold text-white active:bg-amber-600">
                  Review
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ExamPatternCard syllabus={syllabus} />
      <MarksBreakdownCard syllabus={syllabus} />
      <SectionModuleList syllabus={syllabus} mastery={mastery} onStartPractice={onStartPractice} />
      {syllabus && <StudyPlanCard plan={syllabus.studyPlan} />}

      {syllabus && topicProgress.length > 0 && (
        <Suspense fallback={<Card><div className="h-40 animate-pulse rounded-2xl bg-slate-100" /></Card>}>
          <MasteryProgressChart syllabus={syllabus} topicProgress={topicProgress} />
        </Suspense>
      )}

      {syllabus && <SourcesCard sources={syllabus.sources} />}
    </div>
  );
});
ResearchSyllabusView.displayName = 'ResearchSyllabusView';
