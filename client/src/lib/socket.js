import { io } from 'socket.io-client';
import { engine } from './drawing.js';
import { play } from './sound.js';
import { useStore } from './store.js';

export const socket = io({ autoConnect: true });

const S = () => useStore.getState();

// ───────────────────────── session (per tab) ─────────────────────────
// The token lets the server recognise us after a refresh / reconnect, so we
// keep our seat and score. sessionStorage = one identity per tab.
function session() {
  try {
    let token = sessionStorage.getItem('dd:token');
    if (!token) {
      // getRandomValues (unlike randomUUID) also works on plain-http LAN origins.
      token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      sessionStorage.setItem('dd:token', token);
    }
    return { token, activeRoom: sessionStorage.getItem('dd:room') };
  } catch {
    return { token: undefined, activeRoom: null };
  }
}

function setActiveRoom(code) {
  try {
    if (code) sessionStorage.setItem('dd:room', code);
    else sessionStorage.removeItem('dd:room');
  } catch {
    /* ignore */
  }
  const path = code ? `/r/${code}` : '/';
  if (window.location.pathname !== path) window.history.replaceState(null, '', path);
}

export function inviteCodeFromUrl() {
  const m = window.location.pathname.match(/^\/r\/([A-Za-z0-9]{4,8})\/?$/);
  return m ? m[1].toUpperCase() : null;
}

export const inviteLink = (code) => `${window.location.origin}/r/${code}`;

// ───────────────────────── connection lifecycle ─────────────────────────

socket.on('connect', () => {
  useStore.setState({ connection: 'connected' });
  const { code, profile } = S();
  const { activeRoom } = session();
  // Rejoin after a network blip, or after a page refresh in this tab.
  const rejoin = code ?? (activeRoom && activeRoom === inviteCodeFromUrl() && profile.name ? activeRoom : null);
  if (rejoin) joinRoom(rejoin, { silent: true });
});

socket.on('disconnect', () => {
  useStore.setState({ connection: 'disconnected' });
});

socket.io.on('reconnect_attempt', () => useStore.setState({ connection: 'connecting' }));

// ───────────────────────── game state ─────────────────────────

let lastPhase = null;

socket.on('game:state', (state) => {
  const newTurn = S().applyState(state);
  if (newTurn || state.phase === 'lobby' || state.phase === 'gameEnd') engine.reset();
  if (state.phase !== lastPhase) {
    if (state.phase === 'drawing') play('turn');
    if (state.phase === 'gameEnd') play('end');
    lastPhase = state.phase;
  }
});

socket.on('player:upsert', (p) => S().upsertPlayer(p));
socket.on('player:remove', ({ id }) => S().removePlayer(id));
socket.on('player:scores', (updates) => S().updateScores(updates));
socket.on('room:host', ({ hostId }) => S().patchGame({ hostId }));
socket.on('room:settings', (settings) => S().patchGame({ settings }));
socket.on('room:customWords', (customWords) => useStore.setState({ customWords }));

socket.on('turn:words', ({ words, turnId }) => {
  if (S().game?.turnId === turnId) {
    useStore.setState({ wordChoices: words });
    play('choose');
  }
});
socket.on('turn:word', ({ word, turnId }) => {
  if (S().game?.turnId === turnId) useStore.setState({ word });
});
socket.on('turn:hint', ({ mask, turnId }) => {
  if (S().game?.turnId === turnId) S().patchGame({ mask });
});

socket.on('chat:batch', (batch) => {
  S().addMessages(batch);
  const me = S().me;
  for (const m of batch) {
    if (m.type === 'you-guessed') play('guessed');
    else if (m.type === 'close') play('close');
    else if (m.kind === 'guessed' && m.pid !== me) play('other', 250);
  }
});
socket.on('chat:ratelimited', ({ retryMs, reason }) => {
  useStore.setState({ rateLimit: { until: Date.now() + retryMs, reason } });
});

socket.on('draw:ops', (ops) => engine.applyOps(ops));
socket.on('draw:sync', (snapshot) => engine.load(snapshot));

socket.on('room:kicked', () => {
  setActiveRoom(null);
  S().exitRoom('The host removed you from the room.');
});
socket.on('room:replaced', () => {
  setActiveRoom(null);
  S().exitRoom('You opened this room in another tab.');
});

// ───────────────────────── actions ─────────────────────────

const ack = (event, data) =>
  new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ error: 'Not connected to the server. Retrying…' });
      return;
    }
    socket.timeout(8000).emit(event, data, (err, res) => resolve(err ? { error: 'The server did not respond.' } : res));
  });

function onEntered(res) {
  if (res?.ok) {
    setActiveRoom(res.code);
    S().enterRoom(res);
  }
  return res;
}

export async function createRoom() {
  const { profile } = S();
  return onEntered(await ack('room:create', { name: profile.name, color: profile.color, token: session().token }));
}

export async function joinRoom(code, { silent = false } = {}) {
  const { profile } = S();
  const res = await ack('room:join', { code, name: profile.name, color: profile.color, token: session().token });
  if (res?.error && (silent || S().screen === 'room')) {
    setActiveRoom(null);
    S().exitRoom(res.error);
  }
  return onEntered(res);
}

export function leaveRoom() {
  socket.emit('room:leave', {});
  setActiveRoom(null);
  engine.reset();
  S().exitRoom();
}

export const updateSettings = (patch) => ack('room:settings', patch);
export const startGame = () => ack('room:start', {});
export const backToLobby = () => ack('room:lobby', {});
export const kickPlayer = (id) => ack('room:kick', id);
export const chooseWord = (index) => socket.emit('turn:choose', index);
export const sendChat = (text) => socket.emit('chat:send', text);

// ───────────────────────── outgoing strokes ─────────────────────────
// The drawer renders locally at once and ships ops in ~30 Hz batches,
// merging consecutive point ops so a batch is usually a single small array.

const outbox = [];
let flushTimer = null;

function flush() {
  clearTimeout(flushTimer);
  flushTimer = null;
  if (outbox.length) socket.emit('draw:ops', outbox.splice(0, outbox.length));
}

export function drawOp(op) {
  engine.applyOp(op);
  const last = outbox.at(-1);
  if (op[0] === 1 && last?.[0] === 1 && last.length + op.length < 1000) {
    for (let i = 1; i < op.length; i++) last.push(op[i]);
  } else {
    outbox.push(op[0] === 1 ? [...op] : op);
  }
  if (outbox.length >= 100) flush();
  else flushTimer ??= setTimeout(flush, 33);
}
