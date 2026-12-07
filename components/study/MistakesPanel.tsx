import React, { memo, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Repeat2, Trash2, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { MistakeItem, WeaknessPattern, deleteMistake } from '../../services/study/mistakes';
import { isDue } from '../../services/study/srs';

const L = ['A', 'B', 'C', 'D', 'E', 'F'];

const when = (t: number) => {
  const days = Math.round((t - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return 'due today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
};

export const PatternList = memo(({ patterns, limit }: { patterns: WeaknessPattern[]; limit?: number }) => {
  const shown = patterns.filter(p => p.active > 0).slice(0, limit ?? 12);
  if (shown.length === 0) return <p className="text-[14px] text-[#75716A]">No weak spots yet. Mistakes from your papers appear here automatically.</p>;
  return (
    <ul className="space-y-2">
      {shown.map(p => (
        <li key={`${p.section}|${p.concept}`} className="flex items-center gap-3 rounded-xl border border-[#E5E2DC] bg-white px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-[15px] font-semibold text-[#1F1E1D]">{p.concept}</span>
              {p.persistent && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-red-700">Persistent</span>}
            </div>
            <div className="truncate text-[13px] text-[#75716A]">
              {p.section ? `${p.section} · ` : ''}{p.misses} miss{p.misses === 1 ? "" : "es"} in {p.sessions} paper{p.sessions === 1 ? '' : 's'} · {p.active} to fix{p.mastered ? ` · ${p.mastered} mastered` : ''}
            </div>
          </div>
          <span title={`Trend: ${p.trend}`} className={`shrink-0 ${p.trend === 'rising' ? 'text-red-600' : p.trend === 'improving' ? 'text-emerald-600' : 'text-[#9C978E]'}`}>
            {p.trend === 'rising' ? <TrendingUp className="h-4 w-4" /> : p.trend === 'improving' ? <TrendingDown className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
          </span>
        </li>
      ))}
    </ul>
  );
});

const MistakeRow = memo(({ m }: { m: MistakeItem }) => {
  const [open, setOpen] = useState(false);
  const q = m.question;
  const due = m.status === 'learning' && isDue(m.srs, Date.now());
  return (
    <li className="rounded-xl border border-[#E5E2DC] bg-white">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex w-full items-start gap-3 px-3 py-2.5 text-left">
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-[14px] font-medium text-[#1F1E1D]">{q.text || q.question}</div>
          <div className="mt-1 flex flex-wrap gap-x-2 text-[12px] text-[#75716A]">
            <span>{m.concept}</span>
            <span>· missed {m.wrongCount + m.skipCount}×</span>
            <span className={due ? 'font-bold text-[#C96442]' : ''}>· {m.status === 'mastered' ? 'mastered' : when(m.srs.due)}</span>
          </div>
        </div>
        {open ? <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-[#9C978E]" /> : <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-[#9C978E]" />}
      </button>
      {open && (
        <div className="space-y-2 border-t border-[#F4F3EE] px-3 py-3 text-[14px]">
          <ol className="space-y-1">
            {q.options.map((o, i) => (
              <li key={i} className={`rounded-lg px-2 py-1 ${i === q.correctAnswer ? 'bg-emerald-50 font-semibold text-emerald-800' : i === m.lastAnswer ? 'bg-red-50 text-red-800 line-through' : 'text-[#45433F]'}`}>
                {L[i]}. {o}
              </li>
            ))}
          </ol>
          {m.lastAnswer === null && <p className="text-[13px] text-[#75716A]">You skipped this one.</p>}
          {q.explanation && <p className="whitespace-pre-line text-[13px] leading-relaxed text-[#45433F]">{q.explanation}</p>}
          <div className="flex items-center justify-between pt-1 text-[12px] text-[#9C978E]">
            <span>Reviewed {m.srs.reps} in a row · ease {m.srs.ease.toFixed(2)} · interval {m.srs.interval}d</span>
            <button type="button" onClick={() => { if (window.confirm('Remove this question from your revision deck?')) deleteMistake(m.id); }} className="flex items-center gap-1 rounded px-2 py-1 font-bold text-[#75716A] hover:bg-[#F4F3EE]">
              <Trash2 className="h-3.5 w-3.5" />Remove
            </button>
          </div>
        </div>
      )}
    </li>
  );
});

export const MistakesPanel = memo(({ mistakes, patterns, onStartRevision }: {
  mistakes: MistakeItem[];
  patterns: WeaknessPattern[];
  onStartRevision: (kind: 'daily' | 'weekly') => void;
}) => {
  const [filter, setFilter] = useState<'due' | 'learning' | 'mastered'>('due');
  const [shown, setShown] = useState(30);
  const now = Date.now();
  const lists = useMemo(() => ({
    due: mistakes.filter(m => m.status === 'learning' && isDue(m.srs, now)).sort((a, b) => a.srs.due - b.srs.due),
    learning: mistakes.filter(m => m.status === 'learning').sort((a, b) => b.lastMissedAt - a.lastMissedAt),
    mastered: mistakes.filter(m => m.status === 'mastered').sort((a, b) => b.updatedAt - a.updatedAt),
  }), [mistakes, now]);
  const list = lists[filter];

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
        <h3 className="mb-1 text-[16px] font-bold text-[#1F1E1D]">Weak spots across your papers</h3>
        <p className="mb-3 text-[13px] text-[#75716A]">Every wrong answer and every question you opened but skipped is logged here automatically. "Persistent" means missed in two or more papers on different days.</p>
        <PatternList patterns={patterns} />
      </section>

      <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5" role="tablist" aria-label="Filter mistakes">
            {(['due', 'learning', 'mastered'] as const).map(f => (
              <button key={f} role="tab" aria-selected={filter === f} type="button" onClick={() => { setFilter(f); setShown(30); }}
                className={`rounded-full border px-3 py-1.5 text-[13px] font-bold ${filter === f ? 'border-[#1F1E1D] bg-[#1F1E1D] text-white' : 'border-[#E5E2DC] bg-white text-[#5C5A55]'}`}>
                {f === 'due' ? 'Due' : f === 'learning' ? 'Learning' : 'Mastered'} ({lists[f].length})
              </button>
            ))}
          </div>
          {lists.due.length > 0 && (
            <button type="button" onClick={() => onStartRevision('daily')} className="flex items-center gap-1.5 rounded-lg bg-[#C96442] px-3 py-2 text-[13px] font-bold text-white hover:bg-[#A84F32]">
              <Repeat2 className="h-4 w-4" />Revise due
            </button>
          )}
        </div>
        {list.length === 0 ? (
          <p className="text-[14px] text-[#75716A]">{filter === 'due' ? 'Nothing due. Come back tomorrow, or take a practice paper.' : filter === 'mastered' ? 'Answer a past mistake right three reviews in a row and it moves here.' : 'No mistakes logged yet.'}</p>
        ) : (
          <ul className="space-y-2">{list.slice(0, shown).map(m => <MistakeRow key={m.id} m={m} />)}</ul>
        )}
        {list.length > shown && (
          <button type="button" onClick={() => setShown(n => n + 30)} className="mt-3 w-full rounded-lg border border-[#E5E2DC] py-2 text-[13px] font-bold text-[#5C5A55]">Show more</button>
        )}
      </section>
    </div>
  );
});
