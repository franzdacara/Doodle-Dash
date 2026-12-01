import { useEffect, useState } from 'react';
import { serverNow, useStore } from './store.js';

/** Seconds left until a server timestamp, re-rendering ~4x per second. */
export function useCountdown(endsAt) {
  const calc = () => (endsAt ? Math.max(0, Math.ceil((endsAt - serverNow()) / 1000)) : 0);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    if (!endsAt) return undefined;
    const id = setInterval(() => setLeft(calc()), 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt]);
  return left;
}

/** Convenience selectors used across components. */
export function useRole() {
  const me = useStore((s) => s.me);
  const game = useStore((s) => s.game);
  const meGuessed = useStore((s) => s.players[s.me]?.guessed ?? false);
  return {
    me,
    isHost: !!game && game.hostId === me,
    isDrawer: !!game && game.drawerId === me,
    meGuessed,
  };
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for non-secure origins (e.g. testing on a phone over LAN).
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    el.remove();
    return ok;
  }
}
