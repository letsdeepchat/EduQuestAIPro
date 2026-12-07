import React, { memo } from 'react';
import { Flame, Repeat2, Snowflake } from 'lucide-react';
import type { SessionReward } from '../../services/study/gamification';

export interface SessionSummary {
  reward: SessionReward;
  /** New and lapsed mistakes logged from this paper. */
  logged?: { added: number; lapsed: number; reviewed: number };
  /** Revision set results. */
  revision?: { reviewed: number; correct: number; mastered: number; nextDue?: number };
  scheduled?: boolean;
}

/** Shown on the result screen: streak, XP, new badges and what went to the revision deck. */
export const RewardBanner = memo(({ summary, onOpenStudy }: { summary: SessionSummary; onOpenStudy: () => void }) => {
  const { reward, logged, revision } = summary;
  return (
    <section aria-label="Session rewards" className="space-y-3 rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-2 text-[16px] font-extrabold text-orange-800">
          <Flame className="h-6 w-6 fill-orange-400 text-orange-500" aria-hidden="true" />
          {reward.streak}-day streak{reward.streakExtended && reward.streak > 1 ? ' · +1 today' : ''}
        </span>
        <span className="rounded-full bg-white/70 px-2.5 py-1 text-[13px] font-bold text-amber-800">+{reward.xp} XP{summary.scheduled ? ' · on-time bonus' : ''}</span>
        {reward.freezeUsed && <span className="flex items-center gap-1 text-[13px] font-semibold text-sky-700"><Snowflake className="h-4 w-4" />Streak freeze saved yesterday</span>}
      </div>

      {reward.newBadges.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="New badges">
          {reward.newBadges.map(b => (
            <li key={b.id} className="flex items-center gap-2 rounded-xl border border-amber-300 bg-white px-3 py-2 shadow-sm">
              <span className="text-[22px]" aria-hidden="true">{b.emoji}</span>
              <span>
                <span className="block text-[11px] font-bold uppercase tracking-wide text-amber-700">New badge</span>
                <span className="block text-[14px] font-bold text-[#1F1E1D]">{b.title}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {(logged && (logged.added + logged.lapsed) > 0) && (
        <button type="button" onClick={onOpenStudy} className="flex w-full items-center gap-2 rounded-xl bg-white/70 px-3 py-2 text-left text-[14px] text-[#45433F] hover:bg-white">
          <Repeat2 className="h-4 w-4 shrink-0 text-[#C96442]" />
          <span>{logged.added + logged.lapsed} question{logged.added + logged.lapsed === 1 ? '' : 's'} added to your revision deck. They come back tomorrow, then at growing gaps until they stick.</span>
        </button>
      )}
      {revision && (
        <p className="text-[14px] text-[#45433F]">
          {revision.correct}/{revision.reviewed} right.{revision.mastered ? ` ${revision.mastered} mastered and retired.` : ''}
          {revision.reviewed - revision.correct > 0 ? ` ${revision.reviewed - revision.correct} come back tomorrow.` : ''}
        </p>
      )}
    </section>
  );
});
