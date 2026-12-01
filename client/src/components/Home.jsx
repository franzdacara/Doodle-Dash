import { useMemo, useRef, useState } from 'react';
import { AVATAR_COLORS } from '../config.js';
import { createRoom, inviteCodeFromUrl, joinRoom } from '../lib/socket.js';
import { useStore } from '../lib/store.js';
import Avatar from './Avatar.jsx';
import Logo from './Logo.jsx';

const STEPS = [
  ['✏️', 'Draw', 'Pick one of three words and sketch it before the clock runs out.'],
  ['💬', 'Guess', 'Type guesses in chat. Faster guesses earn more points.'],
  ['🏆', 'Win', 'Climb the leaderboard and land on the podium.'],
];

export default function Home() {
  const profile = useStore((s) => s.profile);
  const setProfile = useStore((s) => s.setProfile);
  const connection = useStore((s) => s.connection);
  const inviteCode = useMemo(inviteCodeFromUrl, []);

  const [name, setName] = useState(profile.name);
  const [color, setColor] = useState(() => profile.color ?? AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]);
  const [code, setCode] = useState(inviteCode ?? '');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const nameRef = useRef(null);

  async function go(kind) {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Pick a name first.');
      nameRef.current?.focus();
      return;
    }
    if (kind === 'join' && code.trim().length < 4) {
      setError('Enter the room code from your invite.');
      return;
    }
    setProfile({ name: trimmed, color });
    setBusy(kind);
    setError(null);
    const res = kind === 'create' ? await createRoom() : await joinRoom(code.trim().toUpperCase());
    setBusy(null);
    if (res?.error) setError(res.error);
  }

  const offline = connection !== 'connected';

  return (
    <main className="mx-auto flex min-h-full max-w-xl flex-col items-center justify-center px-4 py-10">
      <Logo />
      <p className="mt-2 text-center font-display text-lg text-indigo-100">Draw, guess and laugh with up to 50 friends per room.</p>

      <form
        className="card mt-8 w-full p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          go(inviteCode || code ? 'join' : 'create');
        }}
      >
        <label className="mb-1.5 block font-display text-sm font-semibold text-slate-500" htmlFor="name">
          Your name
        </label>
        <div className="flex items-center gap-3">
          <Avatar name={name || '?'} color={color} size={44} />
          <input
            id="name"
            ref={nameRef}
            className="field text-lg"
            value={name}
            maxLength={20}
            autoComplete="nickname"
            placeholder="e.g. Picasso"
            onChange={(e) => setName(e.target.value)}
            autoFocus={!profile.name}
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Avatar colour">
          {AVATAR_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={`Colour ${c}`}
              onClick={() => setColor(c)}
              className={`h-7 w-7 rounded-full transition ${color === c ? 'scale-110 ring-4 ring-indigo-200' : 'hover:scale-105'}`}
              style={{ background: c }}
            />
          ))}
        </div>

        {inviteCode ? (
          <div className="mt-6">
            <div className="rounded-xl bg-indigo-50 px-4 py-3 text-indigo-900">
              You've been invited to room <span className="font-display font-bold tracking-widest">{inviteCode}</span>
            </div>
            <button type="submit" className="btn-accent mt-4 w-full py-3.5 text-xl" disabled={!!busy || offline}>
              {busy === 'join' ? 'Joining…' : 'Join game'}
            </button>
            <button type="button" className="mt-3 w-full text-sm text-slate-500 underline-offset-2 hover:underline" onClick={() => go('create')} disabled={!!busy || offline}>
              Create a new private room instead
            </button>
          </div>
        ) : (
          <div className="mt-6">
            <button type="button" className="btn-accent w-full py-3.5 text-xl" onClick={() => go('create')} disabled={!!busy || offline}>
              {busy === 'create' ? 'Creating…' : 'Create private room'}
            </button>
            <div className="my-4 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <span className="h-px flex-1 bg-slate-200" /> or join with a code <span className="h-px flex-1 bg-slate-200" />
            </div>
            <div className="flex gap-2">
              <input
                className="field font-display text-lg uppercase tracking-[0.3em]"
                value={code}
                maxLength={8}
                placeholder="ABC123"
                aria-label="Room code"
                onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, ''))}
              />
              <button type="submit" className="btn-primary px-6" disabled={!!busy || offline}>
                {busy === 'join' ? '…' : 'Join'}
              </button>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">
            {error}
          </p>
        )}
        {offline && <p className="mt-4 text-center text-sm text-slate-500">Connecting to server…</p>}
      </form>

      <ul className="mt-8 grid w-full gap-3 sm:grid-cols-3">
        {STEPS.map(([emoji, title, text]) => (
          <li key={title} className="rounded-2xl bg-white/10 p-4 text-indigo-50 ring-1 ring-white/15 backdrop-blur">
            <div className="text-2xl">{emoji}</div>
            <div className="mt-1 font-display text-lg font-semibold">{title}</div>
            <p className="text-sm text-indigo-100/80">{text}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
