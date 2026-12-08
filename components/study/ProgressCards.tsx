import React, { memo } from 'react';
import { Award, Flame, Snowflake, Star } from 'lucide-react';
import { BADGES, GameState, levelOf, liveStreak } from '../../services/study/gamification';
import { dayKey } from '../../services/study/mistakes';

interface Props {
  game: GameState;
  onOpenLevel?: () => void;
  onOpenStreak?: () => void;
  onOpenBadges?: () => void;
}

const Tile = ({ label, onClick, className, children }: { label: string; onClick?: () => void; className: string; children: React.ReactNode }) => {
  const cls = `relative flex min-h-[124px] flex-col justify-between overflow-hidden rounded-2xl p-3.5 text-left text-white shadow-md ${className} ${onClick ? 'transition-transform active:scale-[0.98]' : ''}`;
  return onClick
    ? <button type="button" onClick={onClick} aria-label={label} className={cls}>{children}</button>
    : <div aria-label={label} className={cls}>{children}</div>;
};

/** Level, streak and badges as three bold cards (profile and settings hub). */
export const ProgressCards = memo(({ game, onOpenLevel, onOpenStreak, onOpenBadges }: Props) => {
  const { level, into, span } = levelOf(game.xp);
  const streak = liveStreak(game);
  const studiedToday = game.activeDays.includes(dayKey(Date.now()));
  const earned = BADGES.filter(b => game.badges[b.id]);
  const latest = [...earned].sort((a, b) => game.badges[b.id] - game.badges[a.id])[0];
  const pct = Math.round((into / span) * 100);
  return (
    <div className="grid grid-cols-3 gap-2.5">
      <Tile label={`Level ${level}, ${into} of ${span} XP to the next level`} onClick={onOpenLevel}
        className="bg-gradient-to-br from-[#D97757] to-[#A84F32]">
        <Star className="h-6 w-6 fill-white/90 text-white" aria-hidden="true" />
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">Level</div>
          <div className="font-display text-[30px] font-extrabold leading-none">{level}</div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.28)' }}>
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: '#FFFFFF' }} />
          </div>
          <div className="mt-1 text-[11px] font-semibold text-white/85">{span - into} XP to go</div>
        </div>
      </Tile>
      <Tile label={`${streak}-day streak${studiedToday ? ', studied today' : ''}`} onClick={onOpenStreak}
        className="bg-gradient-to-br from-[#F59E0B] to-[#C2410C]">
        <span className="flex items-center justify-between">
          <Flame className={`h-6 w-6 ${studiedToday ? 'fill-white text-white' : 'text-white'}`} aria-hidden="true" />
          {game.freezes > 0 && (
            <span title="Streak freezes" className="flex items-center gap-0.5 rounded-full px-1.5 text-[11px] font-bold" style={{ background: 'rgba(255,255,255,0.22)' }}>
              <Snowflake className="h-3 w-3" aria-hidden="true" />{game.freezes}
            </span>
          )}
        </span>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">Streak</div>
          <div className="font-display text-[30px] font-extrabold leading-none">{streak}<span className="ml-0.5 text-[14px]">d</span></div>
          <div className="mt-2 text-[11px] font-semibold text-white/85">{studiedToday ? 'Done today' : 'Study today'} · best {Math.max(game.longestStreak, streak)}</div>
        </div>
      </Tile>
      <Tile label={`${earned.length} of ${BADGES.length} badges earned`} onClick={onOpenBadges}
        className="bg-gradient-to-br from-[#2E7D5B] to-[#14532D]">
        <span className="flex items-center justify-between">
          <Award className="h-6 w-6 text-white" aria-hidden="true" />
          {latest && <span className="text-[20px] leading-none" aria-hidden="true">{latest.emoji}</span>}
        </span>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">Badges</div>
          <div className="font-display text-[30px] font-extrabold leading-none">{earned.length}<span className="text-[14px] text-white/80">/{BADGES.length}</span></div>
          <div className="mt-2 truncate text-[11px] font-semibold text-white/85">{latest ? latest.title : 'Earn your first'}</div>
        </div>
      </Tile>
    </div>
  );
});
