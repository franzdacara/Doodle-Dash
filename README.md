# Doodle Dash

A real-time multiplayer drawing & guessing game. Private rooms of **up to 50 players**: one person draws, everyone else races to guess the word in chat.

- **Frontend:** React 19, Tailwind CSS v4, HTML5 Canvas (Vite)
- **Backend:** Node.js, Express 5, Socket.io 4 (authoritative game server)

> The game name lives in one constant: `APP_NAME` in [client/src/config.js](client/src/config.js) (plus the `<title>` in [client/index.html](client/index.html)).

## Quick start

Requires Node 20+.

```bash
npm install
npm run dev          # server on :3001 + Vite on :5173 (proxied)
```

Open http://localhost:5173, create a room, and share the invite link (`/r/ABC123`).
Vite listens on your LAN too, so phones on the same Wi-Fi can join via `http://<your-ip>:5173/r/ABC123`.

### Try a full 50-player room by yourself

```bash
npm run bots -- ABC123            # adds 49 bots to room ABC123
npm run bots -- ABC123 20         # or just 20
```

Bots chat, draw scribbles on their turn, and guess by filtering the built-in word list against the revealed hint letters (they never see the answer, so custom words stump them).

### Production

```bash
npm run build        # builds client/dist
npm start            # one process serves the app + websockets on $PORT (default 3001)
```

| Env var       | Default | Purpose                                                         |
| ------------- | ------- | --------------------------------------------------------------- |
| `PORT`        | `3001`  | HTTP/WebSocket port                                             |
| `CORS_ORIGIN` | (none)  | Only needed if the client is hosted on a different origin       |
| `API_URL`     | `http://localhost:3001` | (dev only) where Vite proxies `/socket.io` to   |

`GET /health` returns `{ ok, rooms, sockets }` for load balancer checks.

### Tests

```bash
npm test
```

Unit tests cover guess normalisation, Levenshtein, sanitisers, the rate limiter and the stroke protocol. The integration test boots the real server and connects **50 Socket.io clients** through a full game: room cap, host-only controls, secret custom words, word choice, stroke relay, private close guesses, scoring, the guessed-only chat channel, rate limiting, late-joiner canvas sync, early turn end, drawer leaving, podium, kick/ban, host hand-off, refresh-keeps-score and room cleanup.

## Features

**Lobby & invites**: private rooms with a 6-character code (no look-alike characters) and a shareable `/r/CODE` link (uses the native share sheet on mobile). Host controls: rounds, draw time, hint count, word choices, max players, drawers per round, custom words (+ "custom words only"), kick. Custom words are only ever sent to the host. If the host leaves, the crown passes to the longest-present player.

**Canvas**: brush (5 sizes, 22 colours), eraser, flood fill, undo, clear (undoable), keyboard shortcuts (`B` / `E` / `F`, `Ctrl+Z`, `Delete`). Quadratic-curve smoothing, pointer events (mouse, touch, pen) with coalesced events for smooth fast strokes.

**Game loop**: drawer picks 1 of 3 words (auto-pick after 15s; a custom word is always among the options when the host added some), progressive letter hints at evenly spaced intervals (never more than half the letters), time-based scoring, early end when everyone has guessed, a "the word was…" screen with per-turn points, and an end-of-game podium (ties share a place).

**Scoring**
- Guesser: `100 + 400 × timeLeft / drawTime` → 500 for an instant guess, 100 at the buzzer.
- Drawer: each correct guess adds `guesserPoints / (players − 1)`, so the drawer's turn is worth about the average guesser score whether the room has 3 players or 50.

## Built for 50 players

| Problem at 50 players | What we do |
| --- | --- |
| Stroke traffic fans out ×49 | The drawer renders locally and sends **batched ops at ~30 Hz**. Points are integers in a fixed 800×600 space, **delta-encoded** (`[1, 3,-2, 4,-1, …]`). A busy drawer costs roughly 0.5 KB/s per viewer. Socket.io encodes a broadcast once for all recipients. |
| Fill bucket must match on every screen | Every client draws on the same fixed-resolution bitmap (1200×900), so flood fill and undo replay produce identical pixels everywhere. |
| Chat floods | Per-player **token bucket** (burst 5, then ~1 msg / 1.25s), duplicate-message suppression, 100-char cap. The server **batches chat per room every 100 ms**: one emit carrying 10 messages instead of 10 fan-outs. The client keeps the last 150 messages. |
| "X joined" spam | Runs of joins/leaves collapse into "Pixel1, Picasso2 and 43 others joined". |
| Answer leaks | Correct guesses are never broadcast ("Sam guessed the word!" instead). The drawer and players who already guessed chat in a **private channel** (a separate Socket.io room). Near-misses (Levenshtein ≤1, ≤2 for 7+ letter words) and any message *containing* the answer are shown **only to the sender** with a "so close!" badge. While choosing, the drawer can't type one of their options publicly. |
| Leaderboard noise | **Top 10 + your own row** (pinned, with your real rank), a guessed-progress bar, and floating `+points` on score changes. Score updates during a turn are tiny deltas (`[[id, score, guessed]]`), not the full list. |
| Games get very long | "Drawers per round" caps turns per round (players who've drawn least go first, so everyone rotates across rounds). The lobby shows an estimated game length and suggests a cap when it's long. |
| Refreshes and network blips | Per-tab reconnect token: a refresh or blip within 60s (20s in the lobby) restores your seat and score. Late joiners receive the full canvas history. |
| Abuse | Server validates every payload (op shapes, coordinate clamping, colour format, per-turn point and action caps). Drawing ops are rate-limited, socket payloads are capped at 64 KB, room creation and join attempts are rate-limited, and kicked players are banned from the room. |

## Architecture

```
client (React)                          server (Node)
──────────────                          ─────────────
Home / Lobby / Game                     index.js        Express + Socket.io, handler wiring, SPA fallback
lib/socket.js   events ⇄ store          RoomManager.js  code → Room
lib/store.js    zustand state           Room.js         game loop, scoring, hints, chat filter/batching, presence
lib/drawing.js  canvas engine + fill    drawing.js      stroke protocol validation + per-turn history
                                        RateLimiter.js  token bucket
                                        words.js        ~400 default words
```

The server is authoritative: it owns timers, the hidden word, scores and the drawing history. Clients never receive the word unless they are the drawer or have already guessed it.

### Socket protocol

Client → server (acked events reply `{ ok } | { error }`):

| Event | Payload |
| --- | --- |
| `room:create` / `room:join` | `{ name, color, token, code? }` → `{ ok, code, playerId }` |
| `room:settings` | partial settings (host only) |
| `room:start`, `room:lobby`, `room:leave` | – |
| `room:kick` | `playerId` |
| `turn:choose` | word index |
| `draw:ops` | array of ops (below) |
| `chat:send` | text |

Server → client: `game:state` (full snapshot on every phase change), `player:upsert`, `player:remove`, `player:scores`, `room:host`, `room:settings`, `room:customWords` (host only), `turn:words` (drawer only), `turn:word` (drawer + guessed), `turn:hint`, `draw:ops`, `draw:sync` (late joiners), `chat:batch`, `chat:ratelimited`, `room:kicked`, `room:replaced`.

Drawing ops (compact arrays):

```
[0, color, size, x, y]     begin stroke
[1, dx, dy, dx, dy, ...]   extend stroke (deltas)
[2]                        end stroke
[3, x, y, color]           flood fill
[4]                        undo
[5]                        clear (undoable)
```

## Scaling beyond one process

One Node process handles many rooms of 50 comfortably (each room is a few timers and in-memory maps). To scale horizontally, run several instances behind a load balancer with **sticky sessions**, and route by room so a room lives on exactly one instance (e.g. encode a shard ID in the room code, or keep a room → instance map in Redis). Rooms are in memory, so a restart ends active games.
