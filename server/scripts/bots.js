#!/usr/bin/env node
/**
 * Fill a room with bots to try out the 50-player experience.
 *
 *   npm run bots -- <ROOM_CODE> [count=49] [serverUrl=http://localhost:3001]
 *
 * Bots chat a little, draw scribbles when it's their turn, and guess words by
 * filtering the default word list against the revealed hint letters (they never
 * see the answer, so custom words will stump them).
 */
import { io } from 'socket.io-client';
import { DEFAULT_WORDS } from '../src/words.js';

const [code, countArg = '49', url = 'http://localhost:3001'] = process.argv.slice(2);
if (!code) {
  console.error('Usage: npm run bots -- <ROOM_CODE> [count=49] [serverUrl=http://localhost:3001]');
  process.exit(1);
}
const COUNT = Math.max(1, Math.min(49, Number(countArg) || 49));

const NAMES = ['Pixel', 'Doodler', 'Squiggle', 'Inky', 'Sketch', 'Crayon', 'Smudge', 'Blot', 'Picasso', 'Scrawl', 'Brushy', 'Chalk'];
const COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'];
const CHATTER = ['nice!', 'lol', 'what is that 😂', 'hmm', 'so close', 'gg', 'is that a... thing?', 'great drawing', 'no idea', '👀'];
const rand = (n) => Math.floor(Math.random() * n);
const pick = (arr) => arr[rand(arr.length)];
const norm = (s) => s.toLowerCase();

function matchesMask(word, mask) {
  if (!mask || word.length !== mask.length) return false;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === '_' ? word[i] === ' ' || word[i] === '-' : norm(mask[i]) !== norm(word[i])) return false;
  }
  return true;
}

function startBot(i) {
  const name = `${pick(NAMES)}${i + 1}`;
  const token = `bot_${i}_${Math.random().toString(36).slice(2, 10)}`;
  const socket = io(url, { transports: ['websocket'], forceNew: true });
  let me = null;
  let state = null;
  let knowsWord = false;
  let mask = null;
  let tried = new Set();
  let guessTimer = null;
  let drawTimer = null;
  let mutedUntil = 0;

  const stopLoops = () => {
    clearTimeout(guessTimer);
    clearInterval(drawTimer);
    guessTimer = drawTimer = null;
  };

  const say = (text) => {
    if (Date.now() >= mutedUntil) socket.emit('chat:send', text);
  };

  const guessLoop = () => {
    guessTimer = setTimeout(() => {
      if (state?.phase !== 'drawing' || knowsWord) return;
      if (Math.random() < 0.12) say(pick(CHATTER));
      else {
        const candidates = DEFAULT_WORDS.filter((w) => matchesMask(w, mask) && !tried.has(w));
        if (candidates.length) {
          const guess = pick(candidates);
          tried.add(guess);
          say(guess);
        }
      }
      guessLoop();
    }, 2500 + rand(6000));
  };

  const drawLoop = () => {
    let x = 400, y = 300, angle = Math.random() * Math.PI * 2, left = 0;
    drawTimer = setInterval(() => {
      const ops = [];
      if (left <= 0) {
        x = 100 + rand(600);
        y = 100 + rand(400);
        left = 20 + rand(40);
        ops.push([0, pick(COLORS), pick([4, 6, 10, 16]), x, y]);
      }
      const pts = [1];
      for (let k = 0; k < 3; k++) {
        angle += (Math.random() - 0.5) * 0.9;
        const dx = Math.round(Math.cos(angle) * 6);
        const dy = Math.round(Math.sin(angle) * 6);
        x = Math.max(10, Math.min(790, x + dx));
        y = Math.max(10, Math.min(590, y + dy));
        pts.push(dx, dy);
      }
      ops.push(pts);
      left -= 1;
      if (left === 0) ops.push([2]);
      socket.emit('draw:ops', ops);
      if (Math.random() < 0.01) socket.emit('draw:ops', [[3, rand(800), rand(600), pick(COLORS)]]);
    }, 33);
  };

  socket.on('connect', () => {
    socket.emit('room:join', { code, name, token, color: pick(COLORS) }, (res) => {
      if (res?.error) {
        console.log(`${name}: ${res.error}`);
        socket.close();
        return;
      }
      me = res.playerId;
    });
  });

  socket.on('game:state', (s) => {
    const newTurn = s.turnId !== state?.turnId;
    state = s;
    if (newTurn) {
      knowsWord = false;
      tried = new Set();
    }
    mask = s.mask;
    stopLoops();
    if (s.phase === 'drawing') {
      if (s.drawerId === me) drawLoop();
      else guessLoop();
    }
  });
  socket.on('turn:hint', ({ mask: m }) => {
    mask = m;
  });
  socket.on('turn:word', () => {
    knowsWord = true;
    if (Math.random() < 0.3) setTimeout(() => say(pick(['ez', 'gg', 'got it!', 'nice one'])), 1500);
  });
  socket.on('turn:words', ({ words }) => {
    setTimeout(() => socket.emit('turn:choose', rand(words.length)), 800 + rand(2500));
  });
  socket.on('chat:ratelimited', ({ retryMs }) => {
    mutedUntil = Date.now() + retryMs;
  });
  socket.on('room:kicked', () => {
    stopLoops();
    socket.close();
  });
  socket.on('disconnect', stopLoops);
  return socket;
}

console.log(`Adding ${COUNT} bots to room ${code} on ${url} ... (Ctrl+C to remove them)`);
const sockets = [];
for (let i = 0; i < COUNT; i++) {
  sockets.push(startBot(i));
  await new Promise((r) => setTimeout(r, 60));
}
process.on('SIGINT', () => {
  sockets.forEach((s) => s.close());
  process.exit(0);
});
