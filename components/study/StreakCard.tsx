import React, { memo } from 'react';
import { Flame, Snowflake } from 'lucide-react';
import { BADGES, GameState, levelOf, liveStreak } from '../../services/study/gamification';
import { dayKey } from '../../services/study/mistakes';

const lastDays = (n: number, now = Date.now()) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (n - 1 - i));
    return { key: dayKey(d.getTime()), label: d.toLocaleDateString(undefined, { weekday: 'narrow' }) };
  });

/** Compact flame + streak count for the header. */
export const StreakChip = memo(({ game, onClick, due = 0 }: { game: GameState; onClick: () => void; due?: number }) => {
  const streak = liveStreak(game);
  const active = game.activeDays.includes(dayKey(Date.now()));
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Study plan: ${streak}-day streak${due ? `, ${due} revisions due` : ''}`}
      className={`relative flex items-center gap-1 rounded-full border px-2.5 py-1 text-[13px] font-bold transition-colors ${active ? 'border-orange-200 bg-orange-50 text-orange-700' : 'border-[#E5E2DC] bg-white text-[#5C5A55] hover:bg-[#F4F3EE]'}`}
    >
      <Flame className={`h-4 w-4 ${active ? 'fill-orange-400 text-orange-500' : 'text-[#9C978E]'}`} aria-hidden="true" />
      <span>{streak}</span>
      {due > 0 && (
        <span className="ml-0.5 rounded-full bg-[#C96442] px-1.5 text-[11px] font-black leading-[18px] text-white">{due > 99 ? '99+' : due}</span>
      )}
    </button>
  );
});

export const StreakCard = memo(({ game }: { game: GameState }) => {
  const streak = liveStreak(game);
  const days = lastDays(7);
  const active = new Set(game.activeDays);
  const frozen = new Set(game.frozenDays);
  const { level, into, span } = levelOf(game.xp);
  const next = [3, 7, 14, 30, 60, 100, 200, 365].find(n => n > streak);
  const earned = Object.keys(game.badges).length;
  return (
    <section aria-label="Streak" className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full ${streak > 0 ? 'bg-orange-100' : 'bg-[#F4F3EE]'}`}>
            <Flame className={`h-8 w-8 ${streak > 0 ? 'fill-orange-400 text-orange-500' : 'text-[#9C978E]'}`} aria-hidden="true" />
          </span>
          <div>
            <div className="font-display text-[28px] font-extrabold leading-none text-[#1F1E1D]">{streak}<span className="ml-1 text-[15px] font-bold text-[#75716A]">day streak</span></div>
            <div className="mt-1 text-[13px] text-[#75716A]">
              Best {Math.max(game.longestStreak, streak)} · {earned}/{BADGES.length} badges
              {next ? ` · ${next - streak} to ${next}` : ''}
            </div>
          </div>
        </div>
        {game.freezes > 0 && (
          <span title="A streak freeze covers one missed day" className="flex items-center gap-1 rounded-full bg-sky-50 px-2 py-1 text-[12px] font-bold text-sky-700">
            <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />{game.freezes}
          </span>
        )}
      </div>

      <ol className="mt-4 grid grid-cols-7 gap-1.5" aria-label="Last 7 days">
        {days.map(d => {
          const on = active.has(d.key);
          const ice = frozen.has(d.key);
          return (
            <li key={d.key} className="flex flex-col items-center gap-1">
              <span
                aria-label={`${d.key}: ${on ? 'studied' : ice ? 'freeze used' : 'no session'}`}
                className={`flex h-8 w-8 items-center justify-center rounded-full text-[13px] ${on ? 'bg-orange-500 text-white' : ice ? 'bg-sky-100 text-sky-600' : 'bg-[#F4F3EE] text-[#9C978E]'}`}
              >
                {on ? '✓' : ice ? '❄' : ''}
              </span>
              <span className="text-[11px] font-semibold text-[#9C978E]">{d.label}</span>
            </li>
          );
        })}
      </ol>

      <div className="mt-4">
        <div className="mb-1 flex justify-between text-[12px] font-bold text-[#5C5A55]">
          <span>Level {level}</span><span>{game.xp} XP</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-[#F4F3EE]" role="progressbar" aria-valuemin={0} aria-valuemax={span} aria-valuenow={into} aria-label="Progress to next level">
          <div className="h-full rounded-full bg-[#D97757]" style={{ width: `${Math.round((into / span) * 100)}%` }} />
        </div>
      </div>
    </section>
  );
});

export const BadgesGrid = memo(({ game }: { game: GameState }) => (
  <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
    {BADGES.map(b => {
      const at = game.badges[b.id];
      const p = b.progress(game);
      return (
        <li key={b.id} className={`rounded-xl border p-3 ${at ? 'border-amber-200 bg-amber-50' : 'border-[#E5E2DC] bg-white'}`}>
          <div className={`text-[26px] leading-none ${at ? '' : 'opacity-40 grayscale'}`} aria-hidden="true">{b.emoji}</div>
          <div className="mt-2 text-[14px] font-bold text-[#1F1E1D]">{b.title}</div>
          <div className="text-[12px] leading-snug text-[#75716A]">{b.description}</div>
          {at ? (
            <div className="mt-2 text-[11px] font-bold uppercase tracking-wide text-amber-700">Earned {new Date(at).toLocaleDateString()}</div>
          ) : (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#F4F3EE]" aria-label={`${Math.round(p * 100)}% complete`}>
              <div className="h-full bg-[#D97757]" style={{ width: `${Math.round(p * 100)}%` }} />
            </div>
          )}
        </li>
      );
    })}
  </ul>
));
