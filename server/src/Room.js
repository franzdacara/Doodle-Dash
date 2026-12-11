import { DrawingState } from './drawing.js';
import { TokenBucket } from './RateLimiter.js';
import { DEFAULT_WORDS, LEVELS, WORDS_BY_LEVEL, levelForRound } from './words.js';
import {
  cleanText,
  isVisibleChar,
  levenshtein,
  normalizeGuess,
  randomId,
  sanitizeName,
  sanitizeWord,
  shuffle,
} from './util.js';

export const MAX_PLAYERS = 50;

export const DEFAULT_SETTINGS = Object.freeze({
  rounds: 3,
  drawTime: 80, // seconds
  hints: 2, // progressive letter reveals per turn
  maxPlayers: MAX_PLAYERS,
  drawersPerRound: 0, // 0 = everyone draws once per round
  wordChoices: 3,
  // ramp = easy → medium → hard across the rounds; mixed = whole list every
  // round; easy | medium | hard = that level for the whole game.
  difficulty: 'ramp',
  customWords: [],
  customOnly: false,
});

export const DEFAULT_TIMING = Object.freeze({
  chooseMs: 15_000, // drawer's time to pick a word
  turnEndMs: 6_000, // "the word was..." screen
  lobbyGraceMs: 20_000, // keep a disconnected player's slot in the lobby
  gameGraceMs: 60_000, // ...and mid-game (keeps their score for a refresh)
  hostHandoffMs: 5_000, // how long a disconnected host keeps the crown
  chatFlushMs: 100, // chat is broadcast in batches, at most 10x/s per room
});

// Chat anti-spam: burst of 5, then ~1 message every 1.25s.
const CHAT_LIMIT = { capacity: 5, refillPerSec: 0.8, maxLen: 100, dupWindowMs: 4_000 };
// Drawer flushes ~30 batches/s; allow headroom but stop floods.
const DRAW_LIMIT = { capacity: 90, refillPerSec: 60 };

const DIFFICULTIES = ['ramp', 'mixed', ...LEVELS];
const HEX = /^#[0-9a-f]{6}$/i;
const MAX_CUSTOM_WORDS = 1_000;

const clampInt = (v, lo, hi, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

export class Room {
  /**
   * @param {{ io: import('socket.io').Server, code: string, timing?: object, onEmpty?: () => void }} opts
   */
  constructor({ io, code, timing = {}, onEmpty = () => {} }) {
    this.io = io;
    this.code = code;
    this.guessedRoom = `${code}:g`; // socket.io room: drawer + players who guessed
    this.timing = { ...DEFAULT_TIMING, ...timing };
    this.onEmpty = onEmpty;

    this.players = new Map(); // id -> player
    this.tokens = new Map(); // secret reconnect token -> player id
    this.banned = new Set(); // tokens kicked by the host
    this.hostId = null;
    this.hostTimer = null;
    this.settings = { ...DEFAULT_SETTINGS, customWords: [] };

    this.phase = 'lobby'; // lobby | choosing | drawing | turnEnd | gameEnd
    this.round = 0;
    this.turnId = 0;
    this.turnQueue = [];
    this.turnInRound = 0;
    this.turnsInRound = 0;
    this.drawerId = null;
    this.wordChoices = null;
    this.word = null;
    this.wordNorm = null;
    this.revealed = new Set();
    this.phaseEndsAt = 0;
    this.turnGains = new Map();
    this.lastTurn = null;
    this.results = null;
    this.usedWords = new Set();
    this.drawing = new DrawingState();

    this.timers = new Set(); // phase timers, cleared on every phase change
    this.chatQueue = { public: [], guessed: [] };
    this.chatTimer = null;
    this.msgSeq = 0;
    this.destroyed = false;
  }

  // ───────────────────────────── helpers ─────────────────────────────

  get connectedPlayers() {
    return [...this.players.values()].filter((p) => p.connected);
  }

  get inGame() {
    return this.phase === 'choosing' || this.phase === 'drawing' || this.phase === 'turnEnd';
  }

  publicPlayer(p) {
    return { id: p.id, name: p.name, color: p.color, score: p.score, connected: p.connected, guessed: p.guessed };
  }

  publicSettings() {
    const { customWords, ...rest } = this.settings;
    // levelPlan lets the lobby show which round gets which word level.
    const levelPlan = Array.from({ length: rest.rounds }, (_, i) => this.levelFor(i + 1));
    return { ...rest, customWordCount: customWords.length, levelPlan };
  }

  /** Word level for a round: 'easy' | 'medium' | 'hard', or null for a mixed / custom-only pool. */
  levelFor(round) {
    const { difficulty, customOnly, customWords, wordChoices, rounds } = this.settings;
    if (customOnly && customWords.length >= wordChoices) return null; // host's words have no level
    if (difficulty === 'ramp') return levelForRound(round, rounds);
    return LEVELS.includes(difficulty) ? difficulty : null;
  }

  /** Level of the round being played, for display. */
  get level() {
    return this.inGame ? this.levelFor(this.round) : null;
  }

  mask() {
    if (!this.word) return null;
    return [...this.word].map((ch, i) => (isVisibleChar(ch) || this.revealed.has(i) ? ch : '_')).join('');
  }

  state() {
    return {
      code: this.code,
      phase: this.phase,
      round: this.round,
      rounds: this.settings.rounds,
      level: this.level,
      turnId: this.turnId,
      turnInRound: this.turnInRound,
      turnsInRound: this.turnsInRound,
      hostId: this.hostId,
      drawerId: this.drawerId,
      mask: this.phase === 'drawing' ? this.mask() : null,
      endsAt: this.phaseEndsAt,
      serverNow: Date.now(),
      settings: this.publicSettings(),
      players: [...this.players.values()].map((p) => this.publicPlayer(p)),
      lastTurn: this.phase === 'turnEnd' ? this.lastTurn : null,
      results: this.phase === 'gameEnd' ? this.results : null,
    };
  }

  emit(event, data) {
    this.io.to(this.code).emit(event, data);
  }

  socketOf(p) {
    return p?.socketId ? this.io.sockets.sockets.get(p.socketId) : undefined;
  }

  toPlayer(p, event, data) {
    if (p?.socketId) this.io.to(p.socketId).emit(event, data);
  }

  broadcastState() {
    this.emit('game:state', this.state());
  }

  after(ms, fn) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.destroyed) fn();
    }, ms);
    this.timers.add(t);
  }

  clearTimers() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  // ───────────────────────────── chat ─────────────────────────────

  /**
   * Chat is batched per room: with 50 players, one emit carrying 10 messages
   * is far cheaper than 10 separate fan-outs to 50 sockets each.
   */
  queueChat(channel, msg) {
    msg.id = ++this.msgSeq;
    msg.ts = Date.now();
    this.chatQueue[channel].push(msg);
    if (!this.chatTimer) this.chatTimer = setTimeout(() => this.flushChat(), this.timing.chatFlushMs);
  }

  flushChat() {
    this.chatTimer = null;
    const { public: pub, guessed } = this.chatQueue;
    if (pub.length) this.io.to(this.code).emit('chat:batch', pub);
    if (guessed.length) this.io.to(this.guessedRoom).emit('chat:batch', guessed);
    this.chatQueue = { public: [], guessed: [] };
  }

  system(kind, text, extra = {}) {
    this.queueChat('public', { type: 'system', kind, text, ...extra });
  }

  privateMsg(p, msg) {
    this.toPlayer(p, 'chat:batch', [{ id: ++this.msgSeq, ts: Date.now(), ...msg }]);
  }

  handleChat(playerId, raw) {
    const p = this.players.get(playerId);
    if (!p) return;
    const now = Date.now();
    if (!p.chatBucket.take(1, now)) {
      this.toPlayer(p, 'chat:ratelimited', { retryMs: p.chatBucket.msUntil(1, now), reason: 'rate' });
      return;
    }
    const text = cleanText(raw, CHAT_LIMIT.maxLen);
    if (!text) return;
    const norm = normalizeGuess(text);
    if (norm && norm === p.lastMsgNorm && now - p.lastMsgAt < CHAT_LIMIT.dupWindowMs) {
      this.toPlayer(p, 'chat:ratelimited', { retryMs: CHAT_LIMIT.dupWindowMs - (now - p.lastMsgAt), reason: 'duplicate' });
      return;
    }
    p.lastMsgNorm = norm;
    p.lastMsgAt = now;

    const from = { pid: p.id, name: p.name, color: p.color, text };

    if (this.phase === 'drawing') {
      // The drawer and players who already guessed talk in a private channel
      // so they can never leak the answer to people still guessing.
      if (p.id === this.drawerId || p.guessed) {
        this.queueChat('guessed', { type: 'guessed', ...from });
        return;
      }
      if (norm === this.wordNorm) {
        this.correctGuess(p);
        return;
      }
      if (norm && this.isCloseGuess(norm)) {
        // Only the sender sees a near-miss: it would be a huge hint for 49 others.
        this.privateMsg(p, { type: 'close', ...from });
        return;
      }
    }
    if (this.phase === 'choosing' && p.id === this.drawerId && this.wordChoices.some((w) => norm.includes(normalizeGuess(w)))) {
      // Drawer typing one of their options while choosing: keep it to themselves.
      this.privateMsg(p, { type: 'hidden', ...from });
      return;
    }
    this.queueChat('public', { type: 'chat', ...from });
  }

  isCloseGuess(norm) {
    const w = this.wordNorm;
    if (!w) return false;
    if (norm.includes(w)) return true; // "is it apple??" must never go public
    const max = w.length >= 7 ? 2 : 1;
    return levenshtein(norm, w, max) <= max;
  }

  // ───────────────────────────── presence ─────────────────────────────

  join(socket, payload = {}) {
    if (this.destroyed) return { error: 'This room has closed.' };
    let token = typeof payload.token === 'string' && /^[\w-]{8,64}$/.test(payload.token) ? payload.token : null;
    if (token && this.banned.has(token)) return { error: 'The host removed you from this room.' };

    const name = sanitizeName(payload.name);
    const color = typeof payload.color === 'string' && HEX.test(payload.color) ? payload.color.toLowerCase() : '#6366f1';

    let p = token ? this.players.get(this.tokens.get(token)) : undefined;
    let isNew = false;

    if (p) {
      // Reconnect (refresh, network blip, or a duplicated tab taking over).
      if (p.connected && p.socketId !== socket.id) {
        const old = this.socketOf(p);
        if (old) {
          old.emit('room:replaced');
          this.detachSocket(old);
        }
      }
      clearTimeout(p.removeTimer);
      p.removeTimer = null;
      p.socketId = socket.id;
      p.connected = true;
      p.name = name;
      p.color = color;
    } else {
      if (this.players.size >= this.settings.maxPlayers) return { error: `Room is full (${this.settings.maxPlayers} players).` };
      token = token ?? randomId();
      p = {
        id: randomId(),
        token,
        name,
        color,
        score: 0,
        guessed: false,
        drawCount: 0,
        connected: true,
        socketId: socket.id,
        joinedAt: Date.now(),
        chatBucket: new TokenBucket(CHAT_LIMIT.capacity, CHAT_LIMIT.refillPerSec),
        drawBucket: new TokenBucket(DRAW_LIMIT.capacity, DRAW_LIMIT.refillPerSec),
        lastMsgNorm: '',
        lastMsgAt: 0,
        removeTimer: null,
      };
      this.players.set(p.id, p);
      this.tokens.set(token, p.id);
      isNew = true;
      // Late joiners still get a turn this round when everyone draws.
      if (this.inGame && this.settings.drawersPerRound === 0) {
        this.turnQueue.push(p.id);
        this.turnsInRound += 1;
      }
    }

    socket.join(this.code);
    socket.data.room = this;
    socket.data.playerId = p.id;

    if (!this.hostId || !this.players.has(this.hostId)) this.hostId = p.id;
    if (this.hostId === p.id && this.hostTimer) {
      clearTimeout(this.hostTimer);
      this.hostTimer = null;
    }

    const knowsWord = this.phase === 'drawing' && (p.id === this.drawerId || p.guessed);
    if (knowsWord) socket.join(this.guessedRoom);

    // Tell everyone else, then hand the newcomer a full snapshot.
    socket.to(this.code).emit('player:upsert', this.publicPlayer(p));
    if (isNew) this.system('join', `${p.name} joined`, { name: p.name });

    socket.emit('game:state', this.state());
    if (this.phase === 'drawing') socket.emit('draw:sync', this.drawing.snapshot());
    if (this.phase === 'choosing' && p.id === this.drawerId) {
      socket.emit('turn:words', { words: this.wordChoices, turnId: this.turnId });
    }
    if (knowsWord) socket.emit('turn:word', { word: this.word, turnId: this.turnId });
    if (p.id === this.hostId) socket.emit('room:customWords', this.settings.customWords);

    return { ok: true, code: this.code, playerId: p.id, token };
  }

  /** Detach a socket from this room without removing the player. */
  detachSocket(socket) {
    socket.leave(this.code);
    socket.leave(this.guessedRoom);
    if (socket.data.room === this) {
      socket.data.room = null;
      socket.data.playerId = null;
    }
  }

  leave(socket) {
    const id = socket.data.playerId;
    this.detachSocket(socket);
    if (id) this.removePlayer(id);
  }

  handleDisconnect(socket) {
    const p = this.players.get(socket.data.playerId);
    if (!p || p.socketId !== socket.id) return;
    p.connected = false;
    p.socketId = null;
    const grace = this.phase === 'lobby' ? this.timing.lobbyGraceMs : this.timing.gameGraceMs;
    p.removeTimer = setTimeout(() => this.removePlayer(p.id), grace);
    this.emit('player:upsert', this.publicPlayer(p));

    if (this.hostId === p.id && !this.hostTimer) {
      this.hostTimer = setTimeout(() => {
        this.hostTimer = null;
        if (!this.players.get(this.hostId)?.connected) this.reassignHost();
      }, this.timing.hostHandoffMs);
    }
    this.afterPresenceChange(p.id);
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    clearTimeout(p.removeTimer);
    this.players.delete(id);
    this.tokens.delete(p.token);
    this.turnQueue = this.turnQueue.filter((x) => x !== id);
    const sock = this.socketOf(p);
    if (sock) this.detachSocket(sock);

    if (this.players.size === 0) {
      this.destroy();
      return;
    }
    this.emit('player:remove', { id });
    this.system('leave', `${p.name} left`, { name: p.name });
    if (this.hostId === id) this.reassignHost();
    this.afterPresenceChange(id);
  }

  reassignHost() {
    const next = this.connectedPlayers.sort((a, b) => a.joinedAt - b.joinedAt)[0];
    if (!next || next.id === this.hostId) return;
    this.hostId = next.id;
    this.emit('room:host', { hostId: next.id });
    this.toPlayer(next, 'room:customWords', this.settings.customWords);
    this.system('host', `${next.name} is now the host`);
  }

  afterPresenceChange(goneId) {
    if (!this.inGame) return;
    if (this.connectedPlayers.length < 2) {
      this.endGame('not-enough-players');
      return;
    }
    if (goneId === this.drawerId && (this.phase === 'choosing' || this.phase === 'drawing')) {
      this.endTurn('drawer-left');
    } else if (this.phase === 'drawing') {
      this.checkAllGuessed();
    }
  }

  kick(hostId, targetId) {
    if (hostId !== this.hostId || targetId === hostId) return { error: 'Only the host can remove players.' };
    const target = this.players.get(targetId);
    if (!target) return { error: 'Player not found.' };
    this.banned.add(target.token);
    this.toPlayer(target, 'room:kicked');
    this.removePlayer(targetId);
    return { ok: true };
  }

  // ───────────────────────────── settings ─────────────────────────────

  updateSettings(playerId, patch) {
    if (playerId !== this.hostId) return { error: 'Only the host can change settings.' };
    if (this.inGame) return { error: 'Settings are locked while a game is running.' };
    if (!patch || typeof patch !== 'object') return { error: 'Invalid settings.' };

    const s = { ...this.settings };
    if ('rounds' in patch) s.rounds = clampInt(patch.rounds, 1, 10, s.rounds);
    if ('drawTime' in patch) s.drawTime = clampInt(patch.drawTime, 30, 240, s.drawTime);
    if ('hints' in patch) s.hints = clampInt(patch.hints, 0, 5, s.hints);
    if ('maxPlayers' in patch) {
      s.maxPlayers = clampInt(patch.maxPlayers, Math.max(2, this.players.size), MAX_PLAYERS, s.maxPlayers);
    }
    if ('drawersPerRound' in patch) s.drawersPerRound = clampInt(patch.drawersPerRound, 0, MAX_PLAYERS, s.drawersPerRound);
    if ('wordChoices' in patch) s.wordChoices = clampInt(patch.wordChoices, 1, 5, s.wordChoices);
    if ('difficulty' in patch && DIFFICULTIES.includes(patch.difficulty)) s.difficulty = patch.difficulty;
    if ('customOnly' in patch) s.customOnly = Boolean(patch.customOnly);
    if ('customWords' in patch) {
      const raw = Array.isArray(patch.customWords)
        ? patch.customWords.slice(0, MAX_CUSTOM_WORDS * 2)
        : String(patch.customWords ?? '').slice(0, 40_000).split(/[,\n]/);
      const seen = new Set();
      s.customWords = [];
      for (const item of raw) {
        const w = sanitizeWord(String(item));
        if (!w) continue;
        const key = normalizeGuess(w);
        if (seen.has(key)) continue;
        seen.add(key);
        s.customWords.push(w);
        if (s.customWords.length >= MAX_CUSTOM_WORDS) break;
      }
    }
    this.settings = s;
    this.emit('room:settings', this.publicSettings());
    this.toPlayer(this.players.get(this.hostId), 'room:customWords', s.customWords);
    return { ok: true };
  }

  // ───────────────────────────── game loop ─────────────────────────────

  startGame(playerId) {
    if (playerId !== this.hostId) return { error: 'Only the host can start the game.' };
    if (this.inGame) return { error: 'The game is already running.' };
    if (this.connectedPlayers.length < 2) return { error: 'You need at least 2 players to start.' };

    for (const p of this.players.values()) {
      p.score = 0;
      p.guessed = false;
      p.drawCount = 0;
    }
    this.usedWords.clear();
    this.round = 0;
    this.results = null;
    this.lastTurn = null;
    this.system('start', 'The game has started!');
    this.nextRound();
    return { ok: true };
  }

  returnToLobby(playerId) {
    if (playerId !== this.hostId) return { error: 'Only the host can do that.' };
    if (this.phase !== 'gameEnd') return { error: 'The game is still running.' };
    this.phase = 'lobby';
    this.round = 0;
    this.results = null;
    for (const p of this.players.values()) p.score = 0;
    this.broadcastState();
    return { ok: true };
  }

  nextRound() {
    this.round += 1;
    if (this.round > this.settings.rounds) {
      this.endGame('finished');
      return;
    }
    // Players who have drawn least go first, so a capped "drawers per round"
    // still rotates through everyone across rounds.
    const candidates = shuffle(this.connectedPlayers).sort((a, b) => a.drawCount - b.drawCount);
    const limit = this.settings.drawersPerRound || candidates.length;
    this.turnQueue = candidates.slice(0, limit).map((p) => p.id);
    this.turnsInRound = this.turnQueue.length;
    this.turnInRound = 0;
    this.nextTurn();
  }

  resetTurnState() {
    this.drawing.reset();
    this.io.in(this.guessedRoom).socketsLeave(this.guessedRoom);
    for (const p of this.players.values()) p.guessed = false;
    this.drawerId = null;
    this.word = null;
    this.wordNorm = null;
    this.wordChoices = null;
    this.revealed = new Set();
    this.turnGains = new Map();
  }

  nextTurn() {
    this.clearTimers();
    this.resetTurnState();
    if (this.connectedPlayers.length < 2) {
      this.endGame('not-enough-players');
      return;
    }
    let drawer;
    while (this.turnQueue.length && !drawer) {
      const p = this.players.get(this.turnQueue.shift());
      if (p?.connected) drawer = p;
    }
    if (!drawer) {
      this.nextRound();
      return;
    }
    this.turnInRound += 1;
    this.turnId += 1;
    drawer.drawCount += 1;
    this.drawerId = drawer.id;
    this.wordChoices = this.pickWords(this.settings.wordChoices);
    this.phase = 'choosing';
    this.phaseEndsAt = Date.now() + this.timing.chooseMs;
    this.broadcastState();
    this.toPlayer(drawer, 'turn:words', { words: this.wordChoices, turnId: this.turnId });
    this.after(this.timing.chooseMs, () => this.chooseWord(drawer.id, Math.floor(Math.random() * this.wordChoices.length)));
  }

  wordPool() {
    const custom = this.settings.customWords;
    if (this.settings.customOnly && custom.length >= this.settings.wordChoices) return custom;
    const level = this.levelFor(this.round);
    return [...custom, ...(level ? WORDS_BY_LEVEL[level] : DEFAULT_WORDS)];
  }

  pickWords(n) {
    const fresh = (list) => list.filter((w) => !this.usedWords.has(normalizeGuess(w)));
    let pool = fresh(this.wordPool());
    if (pool.length < n) {
      this.usedWords.clear();
      pool = this.wordPool();
    }
    const picks = [];
    // When the host supplied custom words, guarantee one shows up in the choices.
    const custom = fresh(this.settings.customWords);
    if (custom.length && !this.settings.customOnly) picks.push(custom[Math.floor(Math.random() * custom.length)]);
    const seen = new Set(picks.map(normalizeGuess));
    for (const w of shuffle([...pool])) {
      if (picks.length >= n) break;
      const k = normalizeGuess(w);
      if (!seen.has(k)) {
        seen.add(k);
        picks.push(w);
      }
    }
    return shuffle(picks);
  }

  chooseWord(playerId, index) {
    if (this.phase !== 'choosing' || playerId !== this.drawerId) return;
    const i = Number.isInteger(index) && index >= 0 && index < this.wordChoices.length ? index : 0;
    this.clearTimers();
    this.word = this.wordChoices[i];
    this.wordNorm = normalizeGuess(this.word);
    this.usedWords.add(this.wordNorm);
    this.revealed = new Set();
    this.phase = 'drawing';
    const drawMs = this.settings.drawTime * 1000;
    this.phaseEndsAt = Date.now() + drawMs;

    const drawer = this.players.get(this.drawerId);
    this.socketOf(drawer)?.join(this.guessedRoom);
    this.broadcastState();
    this.io.to(this.guessedRoom).emit('turn:word', { word: this.word, turnId: this.turnId });
    this.system('turn', `${drawer.name} is drawing now!`);

    // Progressive hints, evenly spaced; never reveal more than half the letters.
    const letters = [...this.word].filter((ch) => !isVisibleChar(ch)).length;
    const hints = Math.min(this.settings.hints, Math.floor(letters / 2));
    for (let k = 1; k <= hints; k++) this.after((drawMs * k) / (hints + 1), () => this.revealHint());
    this.after(drawMs, () => this.endTurn('time'));
  }

  revealHint() {
    if (this.phase !== 'drawing') return;
    const hidden = [...this.word].map((ch, i) => (isVisibleChar(ch) || this.revealed.has(i) ? -1 : i)).filter((i) => i >= 0);
    if (hidden.length <= 1) return;
    this.revealed.add(hidden[Math.floor(Math.random() * hidden.length)]);
    this.emit('turn:hint', { mask: this.mask(), turnId: this.turnId });
  }

  handleDraw(playerId, ops) {
    if (this.phase !== 'drawing' || playerId !== this.drawerId) return;
    const p = this.players.get(playerId);
    if (!p.drawBucket.take()) return;
    const out = this.drawing.apply(ops);
    if (out) this.socketOf(p)?.to(this.code).emit('draw:ops', out);
  }

  addGain(id, pts) {
    this.turnGains.set(id, (this.turnGains.get(id) ?? 0) + pts);
  }

  correctGuess(p) {
    const total = this.settings.drawTime * 1000;
    const remaining = Math.min(total, Math.max(0, this.phaseEndsAt - Date.now()));
    // Time-based: 500 for an instant guess, down to 100 at the buzzer.
    const points = 100 + Math.round((400 * remaining) / total);
    p.score += points;
    p.guessed = true;
    this.addGain(p.id, points);

    // Drawer earns a share of each guess, normalised by lobby size so a
    // 50-player room doesn't hand the drawer 50x the points.
    const drawer = this.players.get(this.drawerId);
    const eligible = Math.max(1, this.connectedPlayers.length - 1);
    const updates = [[p.id, p.score, true]];
    if (drawer) {
      const share = Math.max(1, Math.round(points / eligible));
      drawer.score += share;
      this.addGain(drawer.id, share);
      updates.push([drawer.id, drawer.score, false]);
    }

    this.socketOf(p)?.join(this.guessedRoom);
    this.toPlayer(p, 'turn:word', { word: this.word, turnId: this.turnId });
    this.privateMsg(p, { type: 'you-guessed', text: this.word, points });
    this.queueChat('public', { type: 'system', kind: 'guessed', pid: p.id, text: `${p.name} guessed the word!` });
    this.emit('player:scores', updates);
    this.checkAllGuessed();
  }

  checkAllGuessed() {
    if (this.phase !== 'drawing') return;
    const waiting = this.connectedPlayers.some((p) => p.id !== this.drawerId && !p.guessed);
    if (!waiting) this.endTurn('all-guessed');
  }

  endTurn(reason) {
    if (this.phase !== 'choosing' && this.phase !== 'drawing') return;
    this.clearTimers();
    this.phase = 'turnEnd';
    this.phaseEndsAt = Date.now() + this.timing.turnEndMs;
    this.lastTurn = {
      word: this.word,
      reason,
      drawerId: this.drawerId,
      gains: [...this.turnGains].sort((a, b) => b[1] - a[1]),
    };
    if (this.word) this.system('reveal', `The word was "${this.word}"`);
    this.broadcastState();
    this.after(this.timing.turnEndMs, () => this.nextTurn());
  }

  endGame(reason) {
    this.clearTimers();
    this.resetTurnState();
    this.turnQueue = [];
    this.phase = 'gameEnd';
    this.phaseEndsAt = 0;
    this.results = {
      reason,
      standings: [...this.players.values()]
        .sort((a, b) => b.score - a.score)
        .map((p) => ({ id: p.id, name: p.name, color: p.color, score: p.score })),
    };
    this.broadcastState();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearTimers();
    clearTimeout(this.chatTimer);
    clearTimeout(this.hostTimer);
    for (const p of this.players.values()) clearTimeout(p.removeTimer);
    this.onEmpty();
  }
}
