import { useMemo, useState } from 'react';
import { useRole } from '../lib/hooks.js';
import { backToLobby, startGame } from '../lib/socket.js';
import { rankPlayers, useStore } from '../lib/store.js';
import Avatar from './Avatar.jsx';
import { CrownIcon } from './Icons.jsx';

const CONFETTI_COLORS = ['#fde047', '#f472b6', '#60a5fa', '#4ade80', '#fb923c', '#c084fc'];

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 4,
        duration: 3 + Math.random() * 3,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        w: 6 + Math.random() * 6,
      })),
    [],
  );
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="absolute top-0 animate-fall rounded-sm"
          style={{ left: `${p.left}%`, width: p.w, height: p.w * 0.45, background: p.color, animationDelay: `${p.delay}s`, animationDuration: `${p.duration}s` }}
        />
      ))}
    </div>
  );
}

// Standings indexes in on-screen order: 2nd, 1st, 3rd.
const SLOTS = [1, 0, 2];
// Block look follows rank, so tied players get identical blocks.
const BLOCK = {
  1: 'h-32 sm:h-40 bg-amber-400',
  2: 'h-24 sm:h-28 bg-slate-300',
  3: 'h-16 sm:h-20 bg-orange-300',
};

export default function Podium() {
  const results = useStore((s) => s.game.results);
  const showToast = useStore((s) => s.showToast);
  const { me, isHost } = useRole();
  const [busy, setBusy] = useState(false);
  const standings = useMemo(() => rankPlayers(results?.standings ?? []), [results]);
  const myPlace = standings.find((p) => p.id === me);

  const act = async (fn) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (res?.error) showToast(res.error, 'error');
  };

  return (
    <div className="card relative flex min-h-[420px] flex-1 flex-col items-center overflow-hidden p-5 lg:min-h-0">
      <Confetti />
      <h2 className="relative font-display text-3xl font-bold sm:text-4xl">Final results</h2>
      {results?.reason === 'not-enough-players' && <p className="relative mt-1 text-sm text-slate-500">The game ended early: not enough players left.</p>}

      <div className="relative mt-6 flex w-full max-w-lg items-end justify-center gap-2 sm:gap-4">
        {SLOTS.map((idx, i) => {
          const p = standings[idx];
          if (!p) return <div key={idx} className="flex-1" />;
          return (
            <div key={p.id} className="flex flex-1 flex-col items-center">
              <div className="relative">
                {p.rank === 1 && <CrownIcon size={28} className="absolute -top-6 left-1/2 -translate-x-1/2 animate-wiggle text-amber-500" />}
                <Avatar name={p.name} color={p.color} size={p.rank === 1 ? 64 : 52} />
              </div>
              <div className="mt-1 max-w-full truncate px-1 font-display font-bold">{p.name}</div>
              <div className="text-sm text-slate-500 tabular-nums">{p.score.toLocaleString()} pts</div>
              <div
                className={`mt-2 flex w-full origin-bottom animate-rise items-start justify-center rounded-t-xl pt-2 font-display text-3xl font-bold text-white/90 ${BLOCK[Math.min(p.rank, 3)]} ${p.id === me ? 'ring-4 ring-indigo-400' : ''}`}
                style={{ animationDelay: `${[0.4, 0.8, 0][i]}s` }}
              >
                {/* Ties share a place: two players on 874 are both "1" */}
                {p.rank}
              </div>
            </div>
          );
        })}
      </div>

      {myPlace && (
        <p className="relative mt-5 rounded-full bg-indigo-50 px-4 py-1.5 font-display font-semibold text-indigo-900">
          You finished #{myPlace.rank} of {standings.length}
          {myPlace.rank === 1 ? ' 🎉' : ''}
        </p>
      )}

      {standings.length > 3 && (
        <ol className="scrollbar-thin relative mt-4 w-full max-w-sm flex-1 space-y-1 overflow-y-auto lg:max-h-none">
          {standings.slice(3, 10).map((p) => (
            <li key={p.id} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${p.id === me ? 'bg-indigo-50' : 'bg-slate-50'}`}>
              <span className="w-7 text-center font-display text-sm font-bold text-slate-500">#{p.rank}</span>
              <Avatar name={p.name} color={p.color} size={22} />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
              <span className="text-sm text-slate-500 tabular-nums">{p.score.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="relative mt-5 flex flex-wrap justify-center gap-3">
        {isHost ? (
          <>
            <button type="button" className="btn-accent px-6 py-3 text-lg" disabled={busy} onClick={() => act(startGame)}>
              Play again
            </button>
            <button type="button" className="btn-ghost px-5 py-3" disabled={busy} onClick={() => act(backToLobby)}>
              Change settings
            </button>
          </>
        ) : (
          <p className="font-display font-semibold text-slate-500">Waiting for the host to start a new game…</p>
        )}
      </div>
    </div>
  );
}
