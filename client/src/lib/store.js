import { create } from 'zustand';
import { MAX_CHAT_MESSAGES } from '../config.js';

const storage = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* private mode etc. */
    }
  },
};

export const initialRoomState = {
  code: null,
  me: null,
  game: null, // latest public game state (minus players)
  players: {}, // id -> { id, name, color, score, connected, guessed }
  messages: [],
  word: null, // the real word, only if we're the drawer or already guessed
  wordChoices: null, // our 3 options when it's our turn to choose
  customWords: [], // host only
  rateLimit: null, // { until, reason }
};

export const useStore = create((set, get) => ({
  connection: 'connecting', // connecting | connected | disconnected
  screen: 'home', // home | room
  profile: storage.get('dd:profile', { name: '', color: null }),
  muted: storage.get('dd:muted', false),
  clockOffset: 0, // serverNow - Date.now()
  toast: null,
  ...initialRoomState,

  setProfile(profile) {
    storage.set('dd:profile', profile);
    set({ profile });
  },
  toggleMuted() {
    const muted = !get().muted;
    storage.set('dd:muted', muted);
    set({ muted });
  },
  showToast(text, tone = 'info') {
    const id = Date.now();
    set({ toast: { id, text, tone } });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 3500);
  },

  enterRoom({ code, playerId }) {
    set({ screen: 'room', code, me: playerId });
  },
  exitRoom(toast) {
    set({ screen: 'home', ...initialRoomState });
    if (toast) get().showToast(toast, 'error');
  },

  applyState(s) {
    const prev = get().game;
    const newTurn = !prev || prev.turnId !== s.turnId;
    const { players, serverNow, ...game } = s;
    set({
      game,
      players: Object.fromEntries(players.map((p) => [p.id, p])),
      clockOffset: serverNow - Date.now(),
      word: newTurn || s.phase === 'lobby' || s.phase === 'gameEnd' ? null : get().word,
      wordChoices: newTurn || s.phase !== 'choosing' ? null : get().wordChoices,
    });
    return newTurn;
  },
  patchGame(patch) {
    const game = get().game;
    if (game) set({ game: { ...game, ...patch } });
  },
  upsertPlayer(p) {
    set({ players: { ...get().players, [p.id]: p } });
  },
  removePlayer(id) {
    const players = { ...get().players };
    delete players[id];
    set({ players });
  },
  updateScores(updates) {
    const players = { ...get().players };
    for (const [id, score, guessed] of updates) {
      if (players[id]) players[id] = { ...players[id], score, guessed };
    }
    set({ players });
  },
  addMessages(batch) {
    const messages = get().messages.concat(batch);
    set({ messages: messages.length > MAX_CHAT_MESSAGES ? messages.slice(-MAX_CHAT_MESSAGES) : messages });
  },
}));

/** Server-synchronised "now", so every client's countdown agrees. */
export const serverNow = () => Date.now() + useStore.getState().clockOffset;

/** Competition ranking (1, 2, 2, 4) by score, ties broken by name for stable order. */
export function rankPlayers(players) {
  const sorted = [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  let rank = 0;
  return sorted.map((p, i) => {
    if (i === 0 || p.score !== sorted[i - 1].score) rank = i + 1;
    return { ...p, rank };
  });
}
