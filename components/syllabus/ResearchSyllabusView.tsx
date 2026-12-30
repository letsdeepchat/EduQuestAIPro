import React, { Suspense, lazy, memo, useMemo } from 'react';
import { CheckCircle2, Play, RotateCcw, Target } from 'lucide-react';
import { GenerationProgress, creep, stageAt, useElapsed } from '../GenerationProgress';
import type { WeakConcept } from '../../services/weakAreas';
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
  /** Concepts missed in past papers on this device (revised in the next exam). */
  weakConcepts?: WeakConcept[];
  /** Number of papers saved on this device. */
  pastPapers?: number;
  /** The topic that comes next in syllabus order, and how many sets are ready to open offline. */
  nextUp?: NextUp;
  /** The detailed research is still running in the background. */
  detailsPending?: boolean;
}

export interface NextUp { topic: Topic; allDone: boolean; ready: number; target: number; onStart: () => void }

/** One tap to the first topic that isn't completed, usually from a set already on the phone. */
const NextUpCard = ({ topic, allDone, ready, target, onStart }: NextUp) => (
  <Card>
    <CardTitle icon={Play}>{allDone ? 'All topics completed' : 'Next topic'}</CardTitle>
    <p className="break-words text-[16px] font-semibold leading-snug text-slate-900">{allDone ? `Revise ${topic.name}` : topic.name}</p>
    {topic.section && <p className="mt-0.5 break-words text-[13px] text-slate-500">{topic.section}</p>}
    <p className="mt-2 flex items-center gap-1.5 text-[13px] text-slate-600" role="status">
      {ready >= target && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />}
      {ready} of {target} practice sets ready offline
    </p>
    <button type="button" onClick={onStart} className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 text-[15px] font-semibold text-white active:bg-indigo-700">
      Start practice
    </button>
  </Card>
);

const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;

const SYLLABUS_STAGES = [
  'Researching official exam pattern',
  'Structuring balanced sections',
  'Calibrating Easy / Medium / Hard mix',
  'Preparing chapters and your study plan',
];

/** Four-stage progress with rotating briefing cards while the syllabus is researched. */
const ResearchProgress = ({ exam, pastPapers = 0, weak = [] }: { exam: string; pastPapers?: number; weak?: WeakConcept[] }) => {
  const s = useElapsed();
  const tips = useMemo(() => [
    `Searching official ${exam} notices and syllabus documents…`,
    'Organizing your syllabus into focused sections based on official exam guidelines…',
    'Balancing question difficulty across Easy, Medium and Hard (about a third each)…',
    'Building 4-option MCQs with step-by-step reasoning and concept explanations…',
    pastPapers > 0
      ? weak.length
        ? `Reviewing your ${pastPapers} past ${pastPapers === 1 ? 'paper' : 'papers'} on this device: your next test will revise ${weak.slice(0, 3).map(w => w.concept).join(', ')}…`
        : `Reviewing your ${pastPapers} past ${pastPapers === 1 ? 'paper' : 'papers'} on this device to reinforce weak topics…`
      : 'Reviewing your local practice history to reinforce weak topics…',
    'The dashboard opens as soon as the sections are ready; official cutoffs and sources are added in the background.',
    'Tip: a syllabus researched in the last 7 days opens instantly next time.',
  ], [exam, pastPapers, weak]);
  return (
    <GenerationProgress
      heading={s < 20 ? 'Building your syllabus…' : 'Still working, trying the next free model…'}
      stages={SYLLABUS_STAGES}
      active={stageAt(s, [0, 4, 8, 12])}
      tips={tips}
      seconds={s}
      progress={creep(s, 12)}
    />
  );
};

/**
 * The syllabus screen, built from fixed cards. The AI only supplies data
 * (normalised by services/syllabus.ts), so the page appears at once: while
 * research runs, the same cards show placeholders, then fill in place.
 */
export const ResearchSyllabusView = memo(({ syllabus, prefs, topicProgress = [], researchedAt, onStartPractice, onStartMock, onStartInterview, onOpenHistory, onRefresh, weakConcepts = [], pastPapers = 0, detailsPending = false, nextUp }: ResearchSyllabusViewProps) => {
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
      {!syllabus && <ResearchProgress exam={prefs.examType} pastPapers={pastPapers} weak={weakConcepts} />}
      <ExamOverviewCard
        syllabus={syllabus}
        examLabel={examLabel}
        onStartMock={onStartMock}
        onStartInterview={onStartInterview}
        onOpenHistory={onOpenHistory}
        onRefresh={onRefresh}
        showInterview={!!syllabus && (syllabus.hasInterview || prefs.className === 'Interview Practice')}
        researchedAt={researchedAt}
        status={syllabus && detailsPending ? 'Ready to practise. Adding official cutoffs, trends and sources…' : undefined}
      />

      {syllabus && nextUp && <NextUpCard {...nextUp} />}

      {syllabus && weakConcepts.length > 0 && (
        <Card className="border-[#F0C7B3] bg-[#FCF3EE]">
          <CardTitle icon={Target}>From your past mistakes</CardTitle>
          <p className="-mt-1 mb-3 text-[13px] leading-snug text-slate-600">
            Your next test adds revision questions on these concepts, based on {pastPapers} {pastPapers === 1 ? 'paper' : 'papers'} saved on this device.
          </p>
          <ul className="flex flex-wrap gap-2">
            {weakConcepts.slice(0, 6).map(w => (
              <li key={`${w.section}|${w.concept}`} className="rounded-full border border-[#F0C7B3] bg-white px-3 py-1.5 text-[13px] font-medium text-slate-800">
                {w.concept}
                <span className="ml-1.5 text-[13px] text-[#C96442]">{w.misses >= 1 ? `${Math.floor(w.misses)} missed` : 'unsure'}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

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
                  <span className="text-[13px] text-amber-700">{Math.round(mastery.get(t.id) || 0)}% mastery</span>
                </span>
                <button type="button" onClick={() => onStartPractice?.(t)} className="h-10 shrink-0 rounded-xl bg-[#B45309] px-3.5 text-[13px] font-semibold text-white active:bg-[#92400E]">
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
