import React, { memo, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronDown, ChevronRight } from 'lucide-react';
import { SyllabusData, Topic } from '../../types';
import { COMPLETED_AT } from '../../services/study/progression';
import { Bar, Card, CardTitle } from './SyllabusCards';

interface SectionModuleListProps {
  syllabus: SyllabusData | null;
  mastery: Map<string, number>;
  onStartPractice?: (topic: Topic) => void;
}

const ChapterRow = memo(({ topic, mastery, onStart }: { topic: Topic; mastery: number; onStart?: (t: Topic) => void }) => {
  const done = mastery >= COMPLETED_AT;
  return (
    <li className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[15px] font-semibold leading-snug text-slate-900">
          {done && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Mastered" />}
          <span className="min-w-0">{topic.name}</span>
        </p>
        {topic.description && <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-slate-500">{topic.description}</p>}
        {mastery > 0 && (
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${done ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${Math.min(100, mastery)}%` }} /></div>
            <span className="text-[13px] tabular-nums text-slate-500">{Math.round(mastery)}%</span>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => onStart?.(topic)}
        aria-label={`Practice ${topic.name}`}
        className={`flex h-10 shrink-0 items-center gap-1 rounded-xl px-3 text-[13px] font-semibold ${done ? 'bg-emerald-50 text-emerald-700 active:bg-emerald-100' : 'bg-indigo-50 text-indigo-700 active:bg-indigo-100'}`}
      >
        {done ? 'Review' : mastery > 0 ? 'Continue' : 'Practice'} <ChevronRight className="h-4 w-4" />
      </button>
    </li>
  );
});
ChapterRow.displayName = 'ChapterRow';

const SectionBlock = memo(({ section, mastery, defaultOpen, onStartPractice }: {
  section: SyllabusData['sections'][number]; mastery: Map<string, number>; defaultOpen: boolean; onStartPractice?: (t: Topic) => void;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const scores = section.topics.map(t => mastery.get(t.id) || 0);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  return (
    <li className="rounded-2xl border border-slate-200">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-xl" aria-hidden>{section.icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-snug text-slate-900">{section.name}</span>
          <span className="block text-[13px] text-slate-500">
            {section.topics.length} chapter{section.topics.length === 1 ? '' : 's'}
            {section.questionCount ? ` · ${section.questionCount} questions` : ''}
            {avg > 0 ? ` · ${avg}% mastery` : ''}
          </span>
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="border-t border-slate-100 px-3.5">
          {section.description && <p className="pt-3 text-[13px] leading-snug text-slate-500">{section.description}</p>}
          <ul className="divide-y divide-slate-100">
            {section.topics.map(t => <ChapterRow key={t.id} topic={t} mastery={mastery.get(t.id) || 0} onStart={onStartPractice} />)}
          </ul>
        </div>
      )}
    </li>
  );
});
SectionBlock.displayName = 'SectionBlock';

/** Sections as collapsible blocks with a practice button per chapter. Only open sections render their chapters. */
export const SectionModuleList = memo(({ syllabus, mastery, onStartPractice }: SectionModuleListProps) => (
  <Card>
    <CardTitle icon={BookOpen} aside={syllabus ? <span className="text-[13px] text-slate-500">{syllabus.sections.length} sections</span> : undefined}>
      Sections and chapters
    </CardTitle>
    {syllabus ? (
      <ul id="syllabus" className="space-y-2.5">
        {syllabus.sections.map((s, i) => (
          <SectionBlock key={s.name} section={s} mastery={mastery} defaultOpen={i === 0} onStartPractice={onStartPractice} />
        ))}
      </ul>
    ) : (
      <ul className="space-y-2.5" aria-hidden>
        {[0, 1, 2, 3].map(i => (
          <li key={i} className="flex items-center gap-3 rounded-2xl border border-slate-200 px-3.5 py-3">
            <span className="h-10 w-10 shrink-0 animate-pulse rounded-xl bg-slate-100" />
            <span className="flex-1 space-y-1.5"><Bar w="w-1/2" /><Bar h="h-3" w="w-1/3" /></span>
          </li>
        ))}
      </ul>
    )}
  </Card>
));
SectionModuleList.displayName = 'SectionModuleList';
