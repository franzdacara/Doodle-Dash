import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { TokenBucket } from './RateLimiter.js';
import { RoomManager } from './RoomManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

/**
 * Builds the HTTP + Socket.io server. Exported so tests can boot it on a
 * random port with shortened timers.
 */
export function createGameServer({ timing, corsOrigin, serveClient = true, log = console } = {}) {
  const app = express();
  app.disable('x-powered-by');
  const server = http.createServer(app);
  const io = new Server(server, {
    // Stroke batches are tiny; anything near this is abuse.
    maxHttpBufferSize: 64 * 1024,
    cors: corsOrigin ? { origin: corsOrigin } : undefined,
    pingInterval: 20_000,
    pingTimeout: 20_000,
  });
  const manager = new RoomManager(io, { timing });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, rooms: manager.rooms.size, sockets: io.engine.clientsCount });
  });

  if (serveClient && fs.existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST, { maxAge: '1h', index: false }));
    // SPA fallback so invite links like /r/ABC123 load the app.
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/socket.io')) return next();
      res.sendFile(path.join(CLIENT_DIST, 'index.html'));
    });
  }

  io.on('connection', (socket) => registerHandlers(socket, manager, log));

  return {
    app,
    server,
    io,
    manager,
    listen(port = 0) {
      return new Promise((resolve) => server.listen(port, () => resolve(server.address().port)));
    },
    async close() {
      manager.closeAll();
      await new Promise((resolve) => io.close(() => resolve()));
    },
  };
}

function registerHandlers(socket, manager, log) {
  const createLimit = new TokenBucket(3, 1 / 20); // 3 rooms, then 1 per 20s
  const joinLimit = new TokenBucket(10, 1); // stops code brute-forcing

  // Every handler is wrapped: a bad payload must never crash the process.
  const on = (event, fn) => {
    socket.on(event, (...args) => {
      const ack = typeof args.at(-1) === 'function' ? args.pop() : () => {};
      try {
        const res = fn(args[0], ack);
        if (res !== undefined) ack(res);
      } catch (err) {
        log.error?.(`[${event}]`, err);
        ack({ error: 'Something went wrong on the server.' });
      }
    });
  };
  const room = () => socket.data.room;
  const me = () => socket.data.playerId;
  const notInRoom = { error: 'You are not in a room.' };

  on('room:create', (payload) => {
    if (!createLimit.take()) return { error: 'You are creating rooms too fast. Try again shortly.' };
    if (manager.isFull) return { error: 'The server is at capacity. Try again later.' };
    room()?.leave(socket);
    const r = manager.create();
    const res = r.join(socket, payload ?? {});
    if (res.error) r.destroy();
    return res;
  });

  on('room:join', (payload) => {
    if (!joinLimit.take()) return { error: 'Too many attempts. Slow down.' };
    const r = manager.get(payload?.code);
    if (!r) return { error: 'Room not found. Double-check the code or link.' };
    if (room() && room() !== r) room().leave(socket);
    return r.join(socket, payload);
  });

  on('room:leave', () => {
    room()?.leave(socket);
    return { ok: true };
  });
  on('room:settings', (patch) => room()?.updateSettings(me(), patch) ?? notInRoom);
  on('room:start', () => room()?.startGame(me()) ?? notInRoom);
  on('room:lobby', () => room()?.returnToLobby(me()) ?? notInRoom);
  on('room:kick', (targetId) => room()?.kick(me(), targetId) ?? notInRoom);
  on('turn:choose', (index) => {
    room()?.chooseWord(me(), index);
  });
  on('draw:ops', (ops) => {
    room()?.handleDraw(me(), ops);
  });
  on('chat:send', (text) => {
    room()?.handleChat(me(), text);
  });

  socket.on('disconnect', () => {
    try {
      room()?.handleDisconnect(socket);
    } catch (err) {
      log.error?.('[disconnect]', err);
    }
  });
}

const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const isMain = Boolean(process.argv[1]) && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url));
if (isMain) {
  const port = Number(process.env.PORT) || 3001;
  const corsOrigin = process.env.CORS_ORIGIN || undefined;
  const game = createGameServer({ corsOrigin });
  game.listen(port).then((p) => {
    const ui = fs.existsSync(CLIENT_DIST) ? `http://localhost:${p}` : 'run the Vite dev server (npm run dev)';
    console.log(`Doodle Dash server listening on :${p}  ·  UI: ${ui}`);
  });
}
