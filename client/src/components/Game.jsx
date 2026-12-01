import { useEffect, useMemo, useState } from 'react';
import { BRUSH_SIZES, PALETTE } from '../config.js';
import { useRole } from '../lib/hooks.js';
import { rankPlayers, useStore } from '../lib/store.js';
import Canvas from './Canvas.jsx';
import Chat from './Chat.jsx';
import { ChatIcon, TrophyIcon } from './Icons.jsx';
import Leaderboard from './Leaderboard.jsx';
import Podium from './Podium.jsx';
import Toolbar, { clearCanvas, undo } from './Toolbar.jsx';
import TopBar from './TopBar.jsx';

function useDrawerShortcuts(enabled, setTool) {
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (e) => {
      const el = e.target;
      if (el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        undo();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (key === 'b') setTool('brush');
        else if (key === 'e') setTool('eraser');
        else if (key === 'f') setTool('fill');
        else if (key === 'delete') clearCanvas();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, setTool]);
}

function MobileTabs() {
  const [tab, setTab] = useState('chat');
  const players = useStore((s) => s.players);
  const me = useStore((s) => s.me);
  const myRank = useMemo(() => rankPlayers(Object.values(players)).find((p) => p.id === me)?.rank, [players, me]);
  const tabCls = (t) =>
    `flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-display text-sm font-semibold transition ${tab === t ? 'bg-white text-ink shadow' : 'text-indigo-100'}`;

  return (
    <div className="flex h-[48vh] min-h-72 flex-col gap-2 lg:hidden">
      <div className="flex gap-1 rounded-xl bg-white/10 p-1 ring-1 ring-white/15" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'chat'} className={tabCls('chat')} onClick={() => setTab('chat')}>
          <ChatIcon size={16} /> Chat
        </button>
        <button type="button" role="tab" aria-selected={tab === 'board'} className={tabCls('board')} onClick={() => setTab('board')}>
          <TrophyIcon size={16} /> Leaderboard{myRank ? ` · #${myRank}` : ''}
        </button>
      </div>
      {/* Chat stays mounted so scroll position and draft survive tab switches */}
      <Chat className={tab === 'chat' ? 'flex flex-1' : 'hidden'} />
      <Leaderboard className={tab === 'board' ? 'flex flex-1' : 'hidden'} />
    </div>
  );
}

export default function Game() {
  const phase = useStore((s) => s.game.phase);
  const { isDrawer } = useRole();
  const [tool, setTool] = useState('brush');
  const [color, setColor] = useState(PALETTE[0]);
  const [size, setSize] = useState(BRUSH_SIZES[1]);
  const canDraw = isDrawer && phase === 'drawing';

  useDrawerShortcuts(canDraw, setTool);

  // Fresh tools for each turn you draw.
  useEffect(() => {
    if (canDraw) setTool('brush');
  }, [canDraw]);

  return (
    <div className="mx-auto flex min-h-full max-w-[1500px] flex-col gap-2 p-2 sm:gap-3 sm:p-3 lg:h-full">
      <TopBar />
      <div className="grid flex-1 gap-2 sm:gap-3 lg:min-h-0 lg:grid-cols-[240px_minmax(0,1fr)_300px]">
        <Leaderboard className="hidden lg:flex" />
        <main className="flex min-w-0 flex-col gap-2 lg:min-h-0">
          {phase === 'gameEnd' ? (
            <Podium />
          ) : (
            <>
              <Canvas tool={tool} color={color} size={size} />
              {canDraw && <Toolbar tool={tool} setTool={setTool} color={color} setColor={setColor} size={size} setSize={setSize} />}
            </>
          )}
        </main>
        <Chat className="hidden lg:flex" />
        <MobileTabs />
      </div>
    </div>
  );
}
