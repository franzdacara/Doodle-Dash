import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { LEADERBOARD_SIZE } from '../config.js';
import { rankPlayers, useStore } from '../lib/store.js';
import Avatar from './Avatar.jsx';
import { CheckIcon, CrownIcon, PencilIcon, TrophyIcon } from './Icons.jsx';

const MEDALS = { 1: '🥇', 2: '🥈', 3: '🥉' };

const Row = memo(function Row({ p, isMe, isDrawer, isHost }) {
  // Floating "+N" when a player's score goes up.
  const prev = useRef(p.score);
  const [gain, setGain] = useState(null);
  useEffect(() => {
    const diff = p.score - prev.current;
    prev.current = p.score;
    if (diff > 0) {
      setGain({ diff, key: Date.now() });
      const t = setTimeout(() => setGain(null), 1400);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [p.score]);

  return (
    <li
      className={`relative flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors ${p.guessed ? 'bg-emerald-100' : isDrawer ? 'bg-indigo-50' : ''} ${isMe ? 'ring-2 ring-indigo-400' : ''} ${p.connected ? '' : 'opacity-45'}`}
    >
      <span className="w-7 shrink-0 text-center font-display text-sm font-bold text-slate-500">{MEDALS[p.rank] ?? `#${p.rank}`}</span>
      <Avatar name={p.name} color={p.color} size={26} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 truncate text-sm leading-tight font-bold">
          <span className="truncate">{p.name}</span>
          {isMe && <span className="shrink-0 font-normal text-slate-400">(you)</span>}
          {isHost && <CrownIcon size={12} className="shrink-0 text-amber-500" />}
        </div>
        <div className="text-xs text-slate-500 tabular-nums">{p.score.toLocaleString()} pts</div>
      </div>
      {isDrawer && <PencilIcon size={16} className="shrink-0 text-indigo-600" />}
      {p.guessed && <CheckIcon size={16} className="shrink-0 text-emerald-600" />}
      {gain && (
        <span key={gain.key} className="pointer-events-none absolute top-0 right-2 animate-float-up font-display text-sm font-bold text-emerald-600">
          +{gain.diff}
        </span>
      )}
    </li>
  );
});

/**
 * With 50 players a full list is noise: show the Top 10 plus your own row
 * (with your real rank) when you're outside it.
 */
export default function Leaderboard({ className = '' }) {
  const players = useStore((s) => s.players);
  const me = useStore((s) => s.me);
  const drawerId = useStore((s) => s.game.drawerId);
  const hostId = useStore((s) => s.game.hostId);
  const phase = useStore((s) => s.game.phase);

  const ranked = useMemo(() => rankPlayers(Object.values(players)), [players]);
  const top = ranked.slice(0, LEADERBOARD_SIZE);
  const myIndex = ranked.findIndex((p) => p.id === me);
  const mine = myIndex >= LEADERBOARD_SIZE ? ranked[myIndex] : null;
  const hidden = ranked.length - top.length - (mine ? 1 : 0);

  const guessers = ranked.filter((p) => p.connected && p.id !== drawerId);
  const guessed = guessers.filter((p) => p.guessed).length;

  const row = (p) => <Row key={p.id} p={p} isMe={p.id === me} isDrawer={p.id === drawerId} isHost={p.id === hostId} />;

  return (
    <aside className={`card min-h-0 flex-col overflow-hidden ${className}`} aria-label="Leaderboard">
      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5">
        <h2 className="flex items-center gap-1.5 font-display text-lg font-bold">
          <TrophyIcon size={18} className="text-amber-500" /> Top {Math.min(LEADERBOARD_SIZE, ranked.length)}
        </h2>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">{ranked.length} players</span>
      </div>
      {phase === 'drawing' && guessers.length > 0 && (
        <div className="border-b border-slate-100 px-3 py-2">
          <div className="flex justify-between text-xs font-semibold text-slate-500">
            <span>Guessed</span>
            <span className="tabular-nums">
              {guessed}/{guessers.length}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(guessed / guessers.length) * 100}%` }} />
          </div>
        </div>
      )}
      <ol className="scrollbar-thin min-h-0 flex-1 space-y-1 overflow-y-auto p-2">{top.map(row)}</ol>
      {/* Your row is pinned outside the scroll area so your rank is always visible. */}
      {mine && (
        <ol className="border-t border-dashed border-slate-200 bg-slate-50/70 p-2" aria-label="Your rank">
          {row(mine)}
        </ol>
      )}
      {hidden > 0 && <p className="border-t border-slate-100 px-3 py-1.5 text-center text-xs text-slate-500">+{hidden} more players</p>}
    </aside>
  );
}
