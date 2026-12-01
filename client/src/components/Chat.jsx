import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CHAT_MAX_LEN } from '../config.js';
import { useRole } from '../lib/hooks.js';
import { sendChat } from '../lib/socket.js';
import { useStore } from '../lib/store.js';

/**
 * In a 50-player room, bursts of "X joined" lines would bury the chat:
 * collapse runs of 3+ joins/leaves into one line.
 */
function collapse(messages) {
  const out = [];
  for (const m of messages) {
    const prev = out.at(-1);
    const groupable = m.type === 'system' && (m.kind === 'join' || m.kind === 'leave') && m.name;
    if (groupable && prev?.kind === m.kind && (prev.names || prev.name)) {
      const names = prev.names ?? [prev.name];
      out[out.length - 1] = { ...prev, id: m.id, names: [...names, m.name] };
    } else {
      out.push(m);
    }
  }
  return out.map((m) => {
    if (!m.names) return m;
    const verb = m.kind === 'join' ? 'joined' : 'left';
    if (m.names.length < 3) return { ...m, text: `${m.names.join(' and ')} ${verb}` };
    return { ...m, text: `${m.names.slice(0, 2).join(', ')} and ${m.names.length - 2} others ${verb}` };
  });
}

const SYSTEM_STYLES = {
  join: 'text-emerald-600',
  leave: 'text-rose-500',
  guessed: 'bg-emerald-50 font-bold text-emerald-700',
  turn: 'font-semibold text-indigo-600',
  reveal: 'bg-amber-50 font-semibold text-amber-800',
  host: 'text-indigo-600',
  start: 'font-semibold text-indigo-600',
};

const Message = memo(function Message({ m }) {
  const who = (
    <span className="font-bold" style={{ color: m.color }}>
      {m.name}
      <span className="text-slate-400">: </span>
    </span>
  );
  switch (m.type) {
    case 'chat':
      return (
        <li className="px-2.5 py-1 break-words">
          {who}
          {m.text}
        </li>
      );
    case 'guessed':
      return (
        <li className="bg-emerald-50 px-2.5 py-1 break-words text-emerald-900" title="Only the drawer and players who guessed can see this">
          <span className="mr-1 text-xs">🔒</span>
          {who}
          {m.text}
        </li>
      );
    case 'close':
      return (
        <li className="bg-amber-50 px-2.5 py-1 break-words">
          {who}
          {m.text}
          <span className="ml-1.5 rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-amber-950">so close!</span>
          <div className="text-xs text-amber-700">Only you can see this guess.</div>
        </li>
      );
    case 'hidden':
      return (
        <li className="bg-slate-100 px-2.5 py-1 break-words text-slate-500 italic">
          {who}
          {m.text}
          <div className="text-xs not-italic">Hidden from others: it's one of your word choices.</div>
        </li>
      );
    case 'you-guessed':
      return (
        <li className="bg-emerald-500 px-2.5 py-1.5 font-display font-semibold text-white">
          🎉 You guessed “{m.text}”! <span className="text-emerald-100">+{m.points}</span>
        </li>
      );
    case 'system':
      return <li className={`px-2.5 py-1 text-sm break-words ${SYSTEM_STYLES[m.kind] ?? 'text-slate-500'}`}>{m.text}</li>;
    default:
      return null;
  }
});

export default function Chat({ className = '' }) {
  const messages = useStore((s) => s.messages);
  const phase = useStore((s) => s.game?.phase);
  const rateLimit = useStore((s) => s.rateLimit);
  const { isDrawer, meGuessed } = useRole();
  const [text, setText] = useState('');
  const [now, setNow] = useState(Date.now);
  const listRef = useRef(null);
  const stickToBottom = useRef(true);

  const items = useMemo(() => collapse(messages), [messages]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [items]);

  const limitedMs = rateLimit ? rateLimit.until - now : 0;
  useEffect(() => {
    if (!rateLimit) return undefined;
    setNow(Date.now());
    const id = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= rateLimit.until) clearInterval(id);
    }, 200);
    return () => clearInterval(id);
  }, [rateLimit]);

  const drawing = phase === 'drawing';
  const placeholder = !drawing
    ? 'Say something…'
    : isDrawer
      ? 'Chat with players who guessed…'
      : meGuessed
        ? 'Only guessed players see this…'
        : 'Type your guess here…';

  function submit(e) {
    e.preventDefault();
    if (!text.trim() || limitedMs > 0) return;
    sendChat(text);
    setText('');
  }

  return (
    // Callers choose the display class (`flex` / `hidden lg:flex`), so it isn't set here.
    <section className={`card min-h-0 flex-col overflow-hidden ${className}`} aria-label="Chat">
      <ul
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
        className="scrollbar-thin min-h-0 flex-1 overflow-y-auto py-1 text-[15px] leading-snug"
        aria-live="polite"
      >
        {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-400">No messages yet. Say hi! 👋</li>}
        {items.map((m) => (
          <Message key={m.id} m={m} />
        ))}
      </ul>
      <form onSubmit={submit} className="border-t border-slate-100 p-2">
        {limitedMs > 0 && (
          <p className="mb-1.5 rounded-lg bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-600" role="alert">
            {rateLimit.reason === 'duplicate' ? 'You just sent that.' : 'Slow down!'} Try again in {Math.ceil(limitedMs / 1000)}s
          </p>
        )}
        <div className="relative">
          <input
            className={`field pr-12 ${drawing && !isDrawer && !meGuessed ? 'border-indigo-300' : ''}`}
            value={text}
            maxLength={CHAT_MAX_LEN}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            enterKeyHint="send"
          />
          {text.length > CHAT_MAX_LEN - 20 && (
            <span className="absolute top-1/2 right-3 -translate-y-1/2 text-xs text-slate-400">{CHAT_MAX_LEN - text.length}</span>
          )}
        </div>
      </form>
    </section>
  );
}
