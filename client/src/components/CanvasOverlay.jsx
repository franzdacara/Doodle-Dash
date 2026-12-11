import { useCountdown, useRole } from '../lib/hooks.js';
import { chooseWord } from '../lib/socket.js';
import { useStore } from '../lib/store.js';
import { LEVEL_LABELS } from '../config.js';
import Avatar from './Avatar.jsx';
import { PencilIcon } from './Icons.jsx';

const REASONS = {
  'all-guessed': 'Everyone guessed it! 🎉',
  time: "Time's up! ⏰",
  'drawer-left': 'The drawer left 🏃',
};

function Shell({ children }) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-ink/85 p-4 text-white backdrop-blur-[3px]">
      <div className="flex max-h-full w-full max-w-md animate-pop flex-col items-center overflow-y-auto text-center">{children}</div>
    </div>
  );
}

function Choosing() {
  const game = useStore((s) => s.game);
  const choices = useStore((s) => s.wordChoices);
  const drawer = useStore((s) => s.players[s.game.drawerId]);
  const { isDrawer } = useRole();
  const left = useCountdown(game.endsAt);
  const banner = game.turnInRound === 1 && (
    <div className="mb-3 rounded-full bg-amber-400 px-4 py-1 font-display text-lg font-bold text-ink">
      Round {game.round} of {game.rounds}
      {LEVEL_LABELS[game.level] && ` · ${LEVEL_LABELS[game.level]} words`}
    </div>
  );

  if (isDrawer && choices) {
    return (
      <Shell>
        {banner}
        <h2 className="font-display text-2xl font-bold sm:text-3xl">Choose a word</h2>
        <p className="mt-1 text-indigo-100">Auto-picks in {left}s</p>
        <div className="mt-5 flex w-full flex-wrap justify-center gap-3">
          {choices.map((w, i) => (
            <button key={w} type="button" className="btn-accent min-w-28 px-5 py-3 text-lg" onClick={() => chooseWord(i)}>
              {w}
            </button>
          ))}
        </div>
      </Shell>
    );
  }
  return (
    <Shell>
      {banner}
      {drawer && <Avatar name={drawer.name} color={drawer.color} size={64} className="animate-wiggle" />}
      <h2 className="mt-3 font-display text-xl font-bold sm:text-2xl">{drawer?.name ?? 'Someone'} is choosing a word…</h2>
      <p className="mt-1 text-indigo-100">Get ready to guess! ({left}s)</p>
    </Shell>
  );
}

function TurnEnd() {
  const lastTurn = useStore((s) => s.game.lastTurn);
  const players = useStore((s) => s.players);
  const { me } = useRole();
  if (!lastTurn) return null;

  const gains = lastTurn.gains.map(([id, pts]) => ({ id, pts, p: players[id] }));
  const shown = gains.slice(0, 8);
  const mine = gains.findIndex((g) => g.id === me);
  if (mine >= 8) shown.push(gains[mine]);
  const guessers = gains.filter((g) => g.id !== lastTurn.drawerId).length;

  return (
    <Shell>
      <p className="font-display text-lg text-indigo-100">{lastTurn.word ? REASONS[lastTurn.reason] : 'Turn skipped'}</p>
      {lastTurn.word && (
        <>
          <p className="mt-1 text-sm text-indigo-200">The word was</p>
          <p className="font-display text-3xl font-bold text-amber-300 sm:text-4xl">{lastTurn.word}</p>
        </>
      )}
      {lastTurn.word && (
        <div className="mt-4 w-full rounded-2xl bg-black/30 p-3 ring-1 ring-white/15">
          {gains.length === 0 ? (
            <p className="text-indigo-100">Nobody got it this time 😅</p>
          ) : (
            <>
              <ul className="space-y-1">
                {shown.map(({ id, pts, p }) => (
                  <li key={id} className={`flex items-center gap-2 rounded-lg px-2 py-0.5 ${id === me ? 'bg-white/15' : ''}`}>
                    {p ? <Avatar name={p.name} color={p.color} size={22} /> : <span className="w-[22px]" />}
                    <span className="min-w-0 flex-1 truncate text-left text-sm font-semibold">
                      {p?.name ?? 'Someone'}
                      {id === me && ' (you)'}
                    </span>
                    {id === lastTurn.drawerId && <PencilIcon size={14} className="text-indigo-200" />}
                    <span className="font-display font-bold text-emerald-300">+{pts}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-indigo-200">
                {guessers} player{guessers === 1 ? '' : 's'} guessed it
                {gains.length > shown.length && ` · ${gains.length - shown.length} more not shown`}
              </p>
            </>
          )}
        </div>
      )}
    </Shell>
  );
}

export default function CanvasOverlay() {
  const phase = useStore((s) => s.game.phase);
  if (phase === 'choosing') return <Choosing />;
  if (phase === 'turnEnd') return <TurnEnd />;
  return null;
}
