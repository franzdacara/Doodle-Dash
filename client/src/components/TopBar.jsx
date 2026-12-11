import { useEffect, useRef } from 'react';
import { useCountdown, useRole } from '../lib/hooks.js';
import { play } from '../lib/sound.js';
import { serverNow, useStore } from '../lib/store.js';
import LevelBadge from './LevelBadge.jsx';
import { InviteButton, LeaveButton, SoundToggle } from './RoomControls.jsx';

function Timer() {
  const phase = useStore((s) => s.game.phase);
  const endsAt = useStore((s) => s.game.endsAt);
  const drawTime = useStore((s) => s.game.settings.drawTime);
  const left = useCountdown(phase === 'gameEnd' ? 0 : endsAt);
  // Ring length: full draw time while drawing; otherwise whatever was left when the phase began.
  const total = useRef({ endsAt: null, current: 1 });
  if (total.current.endsAt !== endsAt) {
    total.current = {
      endsAt,
      current: phase === 'drawing' ? drawTime : Math.max(1, Math.ceil((endsAt - serverNow()) / 1000)),
    };
  }

  useEffect(() => {
    if (phase === 'drawing' && left > 0 && left <= 10) play('tick');
  }, [left, phase]);

  const r = 22;
  const c = 2 * Math.PI * r;
  const frac = Math.min(1, left / total.current);
  const urgent = phase === 'drawing' && left <= 10;

  return (
    <div className={`relative h-14 w-14 shrink-0 ${urgent ? 'animate-wiggle' : ''}`} role="timer" aria-label={`${left} seconds left`}>
      <svg viewBox="0 0 50 50" className="h-full w-full -rotate-90">
        <circle cx="25" cy="25" r={r} fill="#eef2ff" stroke="#e0e7ff" strokeWidth="5" />
        <circle
          cx="25"
          cy="25"
          r={r}
          fill="none"
          stroke={urgent ? '#e11d48' : '#4f46e5'}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: 'stroke-dashoffset 250ms linear' }}
        />
      </svg>
      <span className={`absolute inset-0 flex items-center justify-center font-display text-lg font-bold ${urgent ? 'text-rose-600' : 'text-ink'}`}>
        {phase === 'gameEnd' ? '🏁' : left}
      </span>
    </div>
  );
}

function Blanks({ mask }) {
  const lengths = mask.split(' ').map((w) => w.length);
  return (
    <div className="flex flex-col items-center">
      <div className="flex flex-wrap items-end justify-center gap-x-1 font-display text-[clamp(18px,2.6vw,30px)] leading-none font-bold" aria-label={`Word with ${lengths.join(' and ')} letters`}>
        {[...mask].map((ch, i) =>
          ch === ' ' ? (
            <span key={i} className="w-3" />
          ) : (
            <span key={i} className={`inline-block w-[0.8em] text-center ${ch === '-' || ch === "'" ? '' : 'border-b-[3px] border-ink'}`}>
              {ch === '_' ? ' ' : <span className="animate-pop inline-block text-indigo-600">{ch}</span>}
            </span>
          ),
        )}
        <sup className="ml-1 font-sans text-xs font-bold text-slate-400">{lengths.join(' ')}</sup>
      </div>
    </div>
  );
}

function WordDisplay() {
  const game = useStore((s) => s.game);
  const word = useStore((s) => s.word);
  const drawerName = useStore((s) => s.players[s.game.drawerId]?.name ?? 'Someone');
  const { isDrawer } = useRole();

  let label = null;
  let body = null;
  if (game.phase === 'choosing') {
    body = <p className="font-display text-lg font-semibold text-slate-600">{isDrawer ? 'Pick a word to draw!' : `${drawerName} is choosing a word…`}</p>;
  } else if (game.phase === 'drawing' && word) {
    label = isDrawer ? 'Draw this' : 'You got it!';
    body = <p className={`font-display text-[clamp(20px,2.8vw,32px)] leading-none font-bold tracking-wide ${isDrawer ? 'text-indigo-600' : 'text-emerald-600'}`}>{word}</p>;
  } else if (game.phase === 'drawing' && game.mask) {
    label = 'Guess this';
    body = <Blanks mask={game.mask} />;
  } else if (game.phase === 'turnEnd') {
    label = game.lastTurn?.word ? 'The word was' : null;
    body = <p className="font-display text-2xl font-bold text-amber-600">{game.lastTurn?.word ?? 'Turn skipped'}</p>;
  } else if (game.phase === 'gameEnd') {
    body = <p className="font-display text-2xl font-bold text-indigo-600">Game over!</p>;
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center text-center">
      {label && <span className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">{label}</span>}
      {body}
    </div>
  );
}

export default function TopBar() {
  const round = useStore((s) => s.game.round);
  const rounds = useStore((s) => s.game.rounds);
  const turnInRound = useStore((s) => s.game.turnInRound);
  const turnsInRound = useStore((s) => s.game.turnsInRound);
  const phase = useStore((s) => s.game.phase);
  const level = useStore((s) => s.game.level);

  return (
    <header className="card flex items-center gap-3 px-3 py-2">
      <Timer />
      <div className="hidden w-32 shrink-0 sm:block">
        <div className="flex items-center gap-1.5 font-display text-lg leading-tight font-bold">
          <span>
            Round {Math.min(round, rounds)}
            <span className="text-slate-400">/{rounds}</span>
          </span>
          <LevelBadge level={level} compact />
        </div>
        {phase !== 'gameEnd' && turnsInRound > 0 && (
          <div className="text-xs text-slate-500">
            Turn {turnInRound} of {turnsInRound}
          </div>
        )}
      </div>
      <WordDisplay />
      <div className="flex shrink-0 items-center gap-1.5">
        <span className="hidden md:inline-flex">
          <InviteButton compact />
        </span>
        <SoundToggle />
        <LeaveButton />
      </div>
    </header>
  );
}
