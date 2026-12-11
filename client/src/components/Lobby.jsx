import { useEffect, useState } from 'react';
import { DIFFICULTY_LABELS, DIFFICULTY_OPTIONS, DRAW_TIMES } from '../config.js';
import { useRole } from '../lib/hooks.js';
import { kickPlayer, startGame, updateSettings } from '../lib/socket.js';
import { useStore } from '../lib/store.js';
import Avatar from './Avatar.jsx';
import Chat from './Chat.jsx';
import { CrownIcon, UsersIcon, XIcon } from './Icons.jsx';
import LevelBadge from './LevelBadge.jsx';
import Logo from './Logo.jsx';
import { InviteButton, LeaveButton, SoundToggle } from './RoomControls.jsx';

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const MAX_PLAYER_OPTIONS = [2, 4, 6, 8, 10, 12, 16, 20, 24, 30, 40, 50];
const DRAWER_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20];

function formatDuration(mins) {
  if (mins < 60) return `${Math.max(1, Math.round(mins))} min`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

function Select({ label, value, options, onChange, disabled, format = (v) => v, parse = Number, hint, className = '' }) {
  const opts = options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
  return (
    <div className={className}>
      <label className="block">
        <span className="mb-1 block font-display text-sm font-semibold text-slate-600">{label}</span>
        <select className="field py-2 disabled:bg-slate-50 disabled:text-slate-500" value={value} disabled={disabled} onChange={(e) => onChange(parse(e.target.value))}>
          {opts.map((o) => (
            <option key={o} value={o}>
              {format(o)}
            </option>
          ))}
        </select>
      </label>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

/** "Round 1 [Easy] · Round 2 [Medium] · Rounds 3–4 [Hard]" from the server's per-round level plan. */
function LevelPlan({ plan }) {
  const runs = [];
  plan.forEach((level, i) => {
    const last = runs.at(-1);
    if (last?.level === level) last.to = i + 1;
    else runs.push({ level, from: i + 1, to: i + 1 });
  });
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5">
      {runs.map((r) => (
        <span key={r.from} className="inline-flex items-center gap-1">
          {r.from === r.to ? `Round ${r.from}` : `Rounds ${r.from}–${r.to}`}
          <LevelBadge level={r.level} />
        </span>
      ))}
    </div>
  );
}

function Settings() {
  const settings = useStore((s) => s.game.settings);
  const customWords = useStore((s) => s.customWords);
  const playerCount = useStore((s) => Object.keys(s.players).length);
  const connectedCount = useStore((s) => Object.values(s.players).filter((p) => p.connected).length);
  const showToast = useStore((s) => s.showToast);
  const { isHost } = useRole();
  const [wordsDraft, setWordsDraft] = useState(customWords.join(', '));
  const [starting, setStarting] = useState(false);

  useEffect(() => setWordsDraft(customWords.join(', ')), [customWords]);

  const set = async (patch) => {
    const res = await updateSettings(patch);
    if (res?.error) showToast(res.error, 'error');
  };

  const drawers = settings.drawersPerRound ? Math.min(settings.drawersPerRound, playerCount) : playerCount;
  const turns = settings.rounds * drawers;
  // Rough estimate: drawing usually ends a bit early + choosing + results screen.
  const minutes = (turns * (settings.drawTime * 0.85 + 12)) / 60;
  const longGame = minutes > 45 && settings.drawersPerRound === 0;
  // Same rule as the server: custom-only kicks in once there are enough custom words.
  const customOnlyActive = settings.customOnly && settings.customWordCount >= settings.wordChoices;

  return (
    <section className="card flex flex-col p-5" aria-label="Game settings">
      <h2 className="font-display text-xl font-bold">Game settings</h2>
      {!isHost && <p className="text-sm text-slate-500">Only the host can change these.</p>}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Select label="Rounds" value={settings.rounds} options={range(1, 10)} disabled={!isHost} onChange={(rounds) => set({ rounds })} />
        <Select label="Draw time" value={settings.drawTime} options={DRAW_TIMES} disabled={!isHost} format={(v) => `${v}s`} onChange={(drawTime) => set({ drawTime })} />
        <Select label="Letter hints" value={settings.hints} options={range(0, 5)} disabled={!isHost} format={(v) => (v === 0 ? 'None' : v)} onChange={(hints) => set({ hints })} />
        <Select label="Word choices" value={settings.wordChoices} options={range(1, 5)} disabled={!isHost} onChange={(wordChoices) => set({ wordChoices })} />
        <Select label="Max players" value={settings.maxPlayers} options={MAX_PLAYER_OPTIONS.filter((n) => n >= playerCount)} disabled={!isHost} onChange={(maxPlayers) => set({ maxPlayers })} />
        <Select
          label="Drawers / round"
          value={settings.drawersPerRound}
          options={DRAWER_OPTIONS}
          disabled={!isHost}
          format={(v) => (v === 0 ? 'Everyone' : v)}
          onChange={(drawersPerRound) => set({ drawersPerRound })}
        />
        <Select
          className="col-span-2"
          label="Word difficulty"
          value={settings.difficulty}
          options={DIFFICULTY_OPTIONS}
          disabled={!isHost || customOnlyActive}
          format={(v) => DIFFICULTY_LABELS[v] ?? v}
          parse={String}
          onChange={(difficulty) => set({ difficulty })}
          hint={
            customOnlyActive ? (
              'Custom words only, so there are no difficulty levels.'
            ) : settings.difficulty === 'mixed' ? (
              'Words of every level, every round.'
            ) : settings.levelPlan?.some(Boolean) ? (
              <LevelPlan plan={settings.levelPlan} />
            ) : null
          }
        />
      </div>

      <div className="mt-4">
        <span className="mb-1 flex items-baseline justify-between font-display text-sm font-semibold text-slate-600">
          Custom words
          <span className="font-sans text-xs font-normal text-slate-500">{isHost ? customWords.length : settings.customWordCount} added</span>
        </span>
        {isHost ? (
          <>
            <textarea
              className="field scrollbar-thin h-24 resize-y text-sm"
              placeholder="Comma or line separated, e.g. office party, team mascot, Kevin's mug"
              value={wordsDraft}
              onChange={(e) => setWordsDraft(e.target.value)}
              onBlur={() => wordsDraft !== customWords.join(', ') && set({ customWords: wordsDraft })}
            />
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-indigo-600"
                checked={settings.customOnly}
                disabled={customWords.length < settings.wordChoices}
                onChange={(e) => set({ customOnly: e.target.checked })}
              />
              Use custom words only
              {customWords.length < settings.wordChoices && <span className="text-xs text-slate-400">(add {settings.wordChoices}+ words)</span>}
            </label>
          </>
        ) : (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-500">
            {settings.customWordCount ? `The host added ${settings.customWordCount} secret custom words.` : 'Using the built-in word list.'}
            {settings.customOnly && ' Custom words only.'}
          </p>
        )}
      </div>

      <div className="mt-4 rounded-xl bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
        ≈ <b>{formatDuration(minutes)}</b> · {turns} turns ({drawers} drawer{drawers === 1 ? '' : 's'} × {settings.rounds} round{settings.rounds === 1 ? '' : 's'})
        {longGame && <div className="mt-1 text-xs text-indigo-700">Tip: big lobby? Cap “Drawers / round” to keep the game snappy.</div>}
      </div>

      <div className="mt-5">
        {isHost ? (
          <button
            type="button"
            className="btn-accent w-full py-3.5 text-xl"
            disabled={connectedCount < 2 || starting}
            onClick={async () => {
              setStarting(true);
              const res = await startGame();
              setStarting(false);
              if (res?.error) showToast(res.error, 'error');
            }}
          >
            {connectedCount < 2 ? 'Waiting for players…' : `Start game · ${connectedCount} players`}
          </button>
        ) : (
          <p className="rounded-xl bg-slate-100 py-3 text-center font-display font-semibold text-slate-600">
            Waiting for the host to start<span className="animate-pulse">…</span>
          </p>
        )}
      </div>
    </section>
  );
}

function PlayerGrid() {
  const players = useStore((s) => s.players);
  const hostId = useStore((s) => s.game.hostId);
  const max = useStore((s) => s.game.settings.maxPlayers);
  const showToast = useStore((s) => s.showToast);
  const { me, isHost } = useRole();
  const list = Object.values(players);

  return (
    <section className="card flex min-h-0 flex-col p-5" aria-label="Players">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          <UsersIcon /> Players
        </h2>
        <span className="rounded-full bg-slate-100 px-3 py-1 font-display text-sm font-semibold text-slate-600">
          {list.length} / {max}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${(list.length / max) * 100}%` }} />
      </div>
      <ul className="scrollbar-thin mt-4 grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(140px,1fr))] content-start gap-1.5 overflow-y-auto">
        {list.map((p) => (
          <li
            key={p.id}
            className={`group relative flex animate-pop items-center gap-2 rounded-xl px-2 py-1 ${p.id === me ? 'bg-indigo-50 ring-2 ring-indigo-200' : 'bg-slate-50'} ${p.connected ? '' : 'opacity-40'}`}
            title={p.connected ? p.name : `${p.name} (reconnecting…)`}
          >
            <Avatar name={p.name} color={p.color} size={26} />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">
              {p.name}
              {p.id === me && <span className="font-normal text-slate-400"> (you)</span>}
            </span>
            {p.id === hostId && <CrownIcon size={16} className="shrink-0 text-amber-500" />}
            {isHost && p.id !== me && (
              <button
                type="button"
                className="absolute -top-1.5 -right-1.5 hidden rounded-full bg-rose-500 p-0.5 text-white shadow group-hover:block focus:block"
                aria-label={`Remove ${p.name}`}
                onClick={async () => {
                  if (!window.confirm(`Remove ${p.name} from the room?`)) return;
                  const res = await kickPlayer(p.id);
                  if (res?.error) showToast(res.error, 'error');
                }}
              >
                <XIcon size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {list.length < 2 && <p className="mt-3 text-center text-sm text-slate-500">Share the invite link to get the party started!</p>}
    </section>
  );
}

export default function Lobby() {
  const code = useStore((s) => s.code);
  return (
    <div className="mx-auto flex min-h-full max-w-7xl flex-col gap-4 px-4 py-4 lg:h-full">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Logo size="sm" />
        <div className="flex items-center gap-2">
          <div className="hidden rounded-xl bg-white/10 px-3 py-1.5 text-indigo-100 ring-1 ring-white/15 sm:block">
            Room <span className="font-display text-lg font-bold tracking-widest text-white">{code}</span>
          </div>
          <InviteButton />
          <SoundToggle />
          <LeaveButton />
        </div>
      </header>
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[340px_1fr_320px]">
        <Settings />
        <PlayerGrid />
        <Chat className="flex h-[420px] lg:h-auto" />
      </div>
    </div>
  );
}
