import React, { memo, useState } from 'react';
import { ChevronDown, Clock, FileText, History, Link2, Mic, Play, RefreshCw, Target, TriangleAlert } from 'lucide-react';
import { SyllabusData } from '../../types';

/** Grey bar used while research is running; same size as the text it stands in for. */
export const Bar = ({ w = 'w-full', h = 'h-3.5', dark = false }: { w?: string; h?: string; dark?: boolean }) => (
  <span className={`block animate-pulse rounded ${h} ${w} ${dark ? 'bg-white/20' : 'bg-slate-200'}`} />
);

export const Card = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <section className={`rounded-3xl border border-slate-200 bg-white p-4 sm:p-6 ${className}`}>{children}</section>
);

export const CardTitle = ({ icon: Icon, children, aside }: { icon: typeof Target; children: React.ReactNode; aside?: React.ReactNode }) => (
  <div className="mb-3 flex items-center gap-2">
    <Icon className="h-4 w-4 shrink-0 text-indigo-600" />
    <h2 className="flex-1 text-[13px] font-bold uppercase tracking-wide text-slate-500">{children}</h2>
    {aside}
  </div>
);

interface OverviewProps {
  syllabus: SyllabusData | null;
  examLabel: string;
  status?: React.ReactNode;
  onStartMock?: () => void;
  onStartInterview?: () => void;
  onOpenHistory?: () => void;
  onRefresh?: () => void;
  showInterview: boolean;
  researchedAt?: number;
}

/** Title, short summary and the main actions. */
export const ExamOverviewCard = memo(({ syllabus, examLabel, status, onStartMock, onStartInterview, onOpenHistory, onRefresh, showInterview, researchedAt }: OverviewProps) => {
  const [more, setMore] = useState(false);
  const info = syllabus?.examInfo || '';
  const long = info.length > 220;
  return (
    <section className="rounded-3xl always-dark bg-gradient-to-br from-indigo-600 to-indigo-900 p-5 text-white sm:p-7">
      <p className="text-[13px] font-semibold text-white/90">{examLabel}</p>
      {syllabus ? (
        <h1 className="mt-1 text-[22px] font-bold leading-tight sm:text-3xl">{syllabus.title}</h1>
      ) : (
        <div className="mt-2 space-y-2"><Bar dark h="h-6" w="w-4/5" /><Bar dark h="h-6" w="w-1/2" /></div>
      )}
      <div className="mt-3 text-[14px] leading-relaxed text-indigo-100">
        {syllabus ? (
          info && (
            <>
              <p className={!more && long ? 'line-clamp-3' : ''}>{info}</p>
              {long && (
                <button type="button" onClick={() => setMore(m => !m)} className="mt-1 text-[13px] font-semibold text-white underline-offset-2 hover:underline">
                  {more ? 'Show less' : 'Read more'}
                </button>
              )}
            </>
          )
        ) : (
          <div className="space-y-2"><Bar dark /><Bar dark w="w-11/12" /><Bar dark w="w-2/3" /></div>
        )}
      </div>
      {status && <p className="mt-3 flex items-center gap-2 text-[13px] font-medium text-indigo-100" role="status"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />{status}</p>}

      <div className="mt-5 grid gap-2.5 sm:flex sm:flex-wrap">
        <button type="button" onClick={onStartMock} disabled={!syllabus} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white px-6 text-[15px] font-semibold text-indigo-900 active:bg-indigo-50 disabled:opacity-60">
          <Play className="h-4 w-4 fill-indigo-900" /> Start Mock Test
        </button>
        {showInterview && (
          <button type="button" onClick={onStartInterview} disabled={!syllabus} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-6 text-[15px] font-semibold text-white active:bg-emerald-600 disabled:opacity-60">
            <Mic className="h-4 w-4" /> AI Interview Practice
          </button>
        )}
        <div className="grid grid-cols-2 gap-2.5 sm:flex">
          {onOpenHistory && (
            <button type="button" onClick={onOpenHistory} className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-white/10 px-4 text-[14px] font-semibold text-white active:bg-white/20">
              <History className="h-4 w-4" /> History
            </button>
          )}
          {onRefresh && (
            <button type="button" onClick={onRefresh} disabled={!syllabus} className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-white/10 px-4 text-[14px] font-semibold text-white active:bg-white/20 disabled:opacity-60">
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
          )}
        </div>
      </div>
      {syllabus && researchedAt && (
        <p className="mt-3 text-[13px] text-white/80">Researched {new Date(researchedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}. Tap Refresh to research again.</p>
      )}
    </section>
  );
});
ExamOverviewCard.displayName = 'ExamOverviewCard';

const STATS: { key: keyof SyllabusData; label: string; icon: typeof Target }[] = [
  { key: 'totalQuestions', label: 'Questions', icon: FileText },
  { key: 'totalMarks', label: 'Marks', icon: Target },
  { key: 'duration', label: 'Duration', icon: Clock },
  { key: 'negativeMarking', label: 'Negative marking', icon: TriangleAlert },
];

/** Questions, marks, time, negative marking, pattern, and cutoff / rank trends. */
export const ExamPatternCard = memo(({ syllabus }: { syllabus: SyllabusData | null }) => {
  const [trends, setTrends] = useState(false);
  const hasTrends = !!(syllabus?.cutoff || syllabus?.rankAnalysis);
  return (
    <Card>
      <CardTitle icon={FileText}>Exam pattern</CardTitle>
      <dl className="grid grid-cols-2 gap-2.5">
        {STATS.map(({ key, label, icon: Icon }) => (
          <div key={key} className="min-w-0 rounded-2xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-500"><Icon className="h-3.5 w-3.5" />{label}</dt>
            <dd className="mt-1 break-words text-[14px] font-semibold leading-snug text-slate-900">
              {syllabus ? (String(syllabus[key] || '') || '—') : <Bar w="w-2/3" />}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 text-[14px] leading-relaxed text-slate-700">
        {syllabus ? syllabus.examPattern && <p>{syllabus.examPattern}</p> : <div className="space-y-2"><Bar /><Bar w="w-5/6" /></div>}
      </div>
      {hasTrends && (
        <div className="mt-3 border-t border-slate-100 pt-2">
          <button type="button" aria-expanded={trends} onClick={() => setTrends(t => !t)} className="flex w-full items-center justify-between py-1.5 text-left text-[13px] font-semibold text-indigo-700">
            Cutoff and rank trends <ChevronDown className={`h-4 w-4 transition-transform ${trends ? 'rotate-180' : ''}`} />
          </button>
          {trends && (
            <div className="space-y-2 pb-1 text-[13.5px] leading-relaxed text-slate-700">
              {syllabus?.cutoff && <p><span className="font-semibold text-slate-900">Cutoff: </span>{syllabus.cutoff}</p>}
              {syllabus?.rankAnalysis && <p><span className="font-semibold text-slate-900">Ranks: </span>{syllabus.rankAnalysis}</p>}
            </div>
          )}
        </div>
      )}
    </Card>
  );
});
ExamPatternCard.displayName = 'ExamPatternCard';

/** Questions per section as bars, when the research found the split. */
export const MarksBreakdownCard = memo(({ syllabus }: { syllabus: SyllabusData | null }) => {
  if (syllabus && !syllabus.sections.some(s => s.questionCount)) return null;
  const rows = syllabus ? syllabus.sections.filter(s => s.questionCount) : [];
  const total = rows.reduce((a, s) => a + (s.questionCount || 0), 0) || 1;
  return (
    <Card>
      <CardTitle icon={Target}>Questions per section</CardTitle>
      <ul className="space-y-3">
        {syllabus ? rows.map(s => {
          const pct = Math.round(((s.questionCount || 0) / total) * 100);
          return (
            <li key={s.name}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-[13.5px]">
                <span className="min-w-0 truncate font-medium text-slate-800">{s.icon} {s.name}</span>
                <span className="shrink-0 tabular-nums text-slate-500">{s.questionCount} · {pct}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${pct}%` }} /></div>
            </li>
          );
        }) : [0, 1, 2].map(i => <li key={i} className="space-y-1.5"><Bar w="w-1/2" /><Bar h="h-2" /></li>)}
      </ul>
    </Card>
  );
});
MarksBreakdownCard.displayName = 'MarksBreakdownCard';

export const StudyPlanCard = memo(({ plan }: { plan?: string }) => (plan ? (
  <Card className="border-indigo-100 bg-indigo-50/50">
    <CardTitle icon={Target}>Study plan</CardTitle>
    <p className="text-[14px] leading-relaxed text-slate-700">{plan}</p>
  </Card>
) : null));
StudyPlanCard.displayName = 'StudyPlanCard';

/** Where the research came from, collapsed by default. */
export const SourcesCard = memo(({ sources }: { sources?: { title: string; uri: string }[] }) => {
  const [open, setOpen] = useState(false);
  if (!sources?.length) return null;
  return (
    <Card>
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex w-full items-center gap-2 text-left">
        <Link2 className="h-4 w-4 text-indigo-600" />
        <span className="flex-1 text-[13px] font-bold uppercase tracking-wide text-slate-500">Sources ({sources.length})</span>
        <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul className="mt-3 space-y-2">
          {sources.map(s => (
            <li key={s.uri}>
              <a href={s.uri} target="_blank" rel="noopener noreferrer" className="block truncate text-[13.5px] font-medium text-indigo-700 underline-offset-2 hover:underline">{s.title}</a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
});
SourcesCard.displayName = 'SourcesCard';
