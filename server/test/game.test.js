import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../src/index.js';

const TIMING = {
  chooseMs: 3_000,
  turnEndMs: 150,
  lobbyGraceMs: 300,
  gameGraceMs: 300,
  hostHandoffMs: 100,
  chatFlushMs: 20,
};

class Client {
  constructor(url, name) {
    this.name = name;
    this.token = `tok_${name.replace(/\W/g, '')}_${Math.random().toString(36).slice(2, 10)}`;
    this.socket = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.state = null;
    this.chat = [];
    this.ops = [];
    this.words = null;
    this.word = null;
    this.waiters = [];
    this.socket.onAny((event, data) => {
      if (event === 'game:state') this.state = data;
      if (event === 'chat:batch') this.chat.push(...data);
      if (event === 'draw:ops') this.ops.push(...data);
      if (event === 'turn:words') this.words = data.words;
      if (event === 'turn:word') this.word = data.word;
      for (const w of [...this.waiters]) {
        if (w.event === event && w.pred(data)) {
          this.waiters.splice(this.waiters.indexOf(w), 1);
          clearTimeout(w.timer);
          w.resolve(data);
        }
      }
    });
  }

  ack(event, data) {
    return new Promise((resolve) => this.socket.emit(event, data, resolve));
  }

  send(event, data) {
    this.socket.emit(event, data);
  }

  waitFor(event, pred = () => true, ms = 3_000) {
    return new Promise((resolve, reject) => {
      const w = { event, pred, resolve };
      w.timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        reject(new Error(`${this.name}: timed out waiting for ${event}`));
      }, ms);
      this.waiters.push(w);
    });
  }

  join(code) {
    return this.ack('room:join', { code, name: this.name, token: this.token, color: '#22c55e' });
  }

  close() {
    this.socket.close();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setupRoom(url, count) {
  const host = new Client(url, 'Host');
  const created = await host.ack('room:create', { name: 'Host', token: host.token });
  assert.ok(created.ok, JSON.stringify(created));
  const others = Array.from({ length: count - 1 }, (_, i) => new Client(url, `P${i + 1}`));
  const results = await Promise.all(others.map((c) => c.join(created.code)));
  results.forEach((r) => assert.ok(r.ok, JSON.stringify(r)));
  return { code: created.code, host, others, all: [host, ...others] };
}

describe('50-player room', () => {
  let game;
  let url;
  before(async () => {
    game = createGameServer({ timing: TIMING, serveClient: false, log: { error() {} } });
    const port = await game.listen(0);
    url = `http://localhost:${port}`;
  });
  after(() => game.close());

  test('full game flow: lobby → turns → scoring → podium', async () => {
    const { code, host, others, all } = await setupRoom(url, 50);
    const room = game.manager.get(code);
    assert.equal(room.players.size, 50);

    // ── 51st player is turned away
    const extra = new Client(url, 'Extra');
    const full = await extra.join(code);
    assert.match(full.error, /full/i);
    extra.close();

    // ── host controls
    assert.match((await others[0].ack('room:start', {})).error, /host/i);
    const settingsSeen = others[0].waitFor('room:settings');
    const customSeen = host.waitFor('room:customWords', (w) => w.length === 2);
    const res = await host.ack('room:settings', {
      rounds: 1,
      drawTime: 30,
      hints: 2,
      drawersPerRound: 2,
      customWords: 'zebra crossing, moon cake, zebra crossing, x',
    });
    assert.ok(res.ok);
    const pub = await settingsSeen;
    assert.equal(pub.customWords, undefined, 'custom words must not leak to non-hosts');
    assert.equal(pub.customWordCount, 2);
    assert.deepEqual(await customSeen, ['zebra crossing', 'moon cake']);

    // ── start: one drawer gets 3 word choices, nobody else does
    const choosing = all.map((c) => c.waitFor('game:state', (s) => s.phase === 'choosing'));
    assert.ok((await host.ack('room:start', {})).ok);
    const [state] = await Promise.all(choosing);
    const drawer = all.find((c) => c.state.drawerId && c.socket && room.players.get(c.state.drawerId).token === c.token);
    if (!drawer.words) await drawer.waitFor('turn:words');
    assert.equal(drawer.words.length, 3);
    assert.ok(
      drawer.words.some((w) => w === 'zebra crossing' || w === 'moon cake'),
      'a custom word is always offered when the host added some',
    );
    await sleep(30);
    assert.equal(all.filter((c) => c.words).length, 1);
    assert.equal(state.round, 1);

    // ── drawer picks; guessers only see blanks
    const guessers = all.filter((c) => c !== drawer);
    const drawing = guessers.map((c) => c.waitFor('game:state', (s) => s.phase === 'drawing'));
    drawer.send('turn:choose', 0);
    const [drawState] = await Promise.all(drawing);
    const word = drawer.words[0];
    await sleep(20);
    assert.equal(drawer.word, word);
    assert.ok(guessers.every((c) => c.word === null), 'word is never sent to guessers');
    assert.equal(drawState.mask.length, word.length);
    assert.ok(!/[a-z]/i.test(drawState.mask), 'no letters revealed at the start');

    // ── strokes are relayed to everyone but the drawer
    const [watcher] = guessers;
    const gotOps = watcher.waitFor('draw:ops');
    drawer.send('draw:ops', [[0, '#112233', 6, 100, 100], [1, 3, 3, 4, 4], [2]]);
    assert.deepEqual(await gotOps, [[0, '#112233', 6, 100, 100], [1, 3, 3, 4, 4], [2]]);
    // a non-drawer cannot draw
    guessers[1].send('draw:ops', [[5]]);
    await sleep(50);
    assert.equal(room.drawing.actions.length, 1);
    assert.equal(drawer.ops.length, 0);

    // ── close guesses are private to the sender
    const [g1, g2, g3] = guessers;
    const near = word.slice(0, -1) + (word.endsWith('z') ? 'y' : 'z');
    g1.send('chat:send', near);
    await g1.waitFor('chat:batch', (b) => b.some((m) => m.type === 'close'));
    await sleep(60);
    assert.ok(!g2.chat.some((m) => m.text === near), 'near-miss must not be broadcast');

    // ── correct guess: points, private word reveal, answer never broadcast
    const scoreUpdate = g2.waitFor('player:scores');
    g1.send('chat:send', word.toUpperCase());
    const updates = await scoreUpdate;
    const [, pts] = updates[0];
    assert.ok(pts >= 100 && pts <= 500, `time-based score in range, got ${pts}`);
    assert.equal(updates.length, 2, 'drawer earns a share too');
    await g2.waitFor('chat:batch', (b) => b.some((m) => m.kind === 'guessed'));
    await sleep(30);
    assert.equal(g1.word, word);
    for (const c of guessers.slice(1)) {
      assert.ok(!c.chat.some((m) => normalize(m.text ?? '').includes(normalize(word))), `${c.name} saw the answer`);
    }

    // ── guessed players chat in a private channel
    g1.send('chat:send', 'gg that was easy');
    await drawer.waitFor('chat:batch', (b) => b.some((m) => m.type === 'guessed'));
    await sleep(40);
    assert.ok(!g2.chat.some((m) => m.text === 'gg that was easy'));

    // ── rate limiting
    const limited = g3.waitFor('chat:ratelimited');
    for (let i = 0; i < 10; i++) g3.send('chat:send', `spam ${i}`);
    assert.ok((await limited).retryMs > 0);
    await sleep(60);
    assert.ok(g2.chat.filter((m) => m.pid && m.text?.startsWith('spam')).length <= 5);

    // ── late joiner gets the canvas history (after a free slot opens up)
    // (pick someone who isn't queued to draw next, so turn 2 still happens)
    const leaver = guessers.slice(3).find((c) => !room.turnQueue.includes(room.tokens.get(c.token)));
    await leaver.ack('room:leave', {});
    leaver.close();
    const late = new Client(url, 'Late');
    const syncP = late.waitFor('draw:sync');
    assert.ok((await late.join(code)).ok);
    const sync = await syncP;
    assert.equal(sync.actions.length, 1);
    assert.deepEqual(sync.actions[0].p, [100, 100, 103, 103, 107, 107]);

    // ── everyone guesses → turn ends early, then turn 2 starts
    const remaining = [...guessers.slice(1).filter((c) => c !== leaver), late];
    const turnEnd = g1.waitFor('game:state', (s) => s.phase === 'turnEnd', 5_000);
    for (const c of remaining) if (c !== g3) c.send('chat:send', word);
    await sleep(1_500); // g3 spammed earlier and must wait out its rate limit
    g3.send('chat:send', word);
    const endState = await turnEnd;
    assert.equal(endState.lastTurn.reason, 'all-guessed');
    assert.equal(endState.lastTurn.word, word);
    assert.ok(endState.lastTurn.gains.length >= 50);

    const turn2 = await g1.waitFor('game:state', (s) => s.phase === 'choosing' && s.turnId === 2, 5_000);
    assert.notEqual(turn2.drawerId, drawState.drawerId);
    assert.ok(turn2.players.every((p) => !p.guessed), 'guessed flags reset each turn');

    // ── second (final) turn: drawer leaves mid-choice → turn skipped → game over
    const drawer2 = [...remaining, g1, drawer].find((c) => room.players.get(turn2.drawerId)?.token === c.token);
    const connected = [...remaining, g1, drawer].filter((c) => c !== drawer2);
    const podium = connected[0].waitFor('game:state', (s) => s.phase === 'gameEnd', 5_000);
    drawer2.close();
    const final = await podium;
    const scores = final.results.standings.map((s) => s.score);
    assert.deepEqual(scores, [...scores].sort((a, b) => b - a), 'standings sorted by score');
    assert.ok(final.results.standings[0].score > 0);

    // ── host can return to lobby
    await sleep(TIMING.hostHandoffMs + 50);
    const hostNow = connected.find((c) => room.players.get(room.hostId)?.token === c.token);
    assert.match((await connected.find((c) => c !== hostNow).ack('room:lobby', {})).error, /host/i);
    assert.ok((await hostNow.ack('room:lobby', {})).ok);
    all.forEach((c) => c.close());
    late.close();
  });

  test('host can kick, kicked players cannot rejoin; host hands off on leave', async () => {
    const { code, host, others } = await setupRoom(url, 3);
    const [a, b] = others;
    const kicked = a.waitFor('room:kicked');
    assert.ok((await host.ack('room:kick', game.manager.get(code).tokens.get(a.token))).ok);
    await kicked;
    assert.match((await a.join(code)).error, /removed/i);

    const newHost = b.waitFor('room:host');
    await host.ack('room:leave', {});
    assert.equal((await newHost).hostId, game.manager.get(code).tokens.get(b.token));
    [host, a, b].forEach((c) => c.close());
  });

  test('a refresh within the grace period keeps your score and seat', async () => {
    const { code, host, others } = await setupRoom(url, 2);
    const room = game.manager.get(code);
    const id = room.tokens.get(others[0].token);
    room.players.get(id).score = 777;
    others[0].close();
    await sleep(50);
    assert.equal(room.players.get(id).connected, false);
    const again = new Client(url, 'P1');
    again.token = others[0].token;
    const res = await again.join(code);
    assert.equal(res.playerId, id);
    assert.equal(again.state.players.find((p) => p.id === id).score, 777);
    [host, again].forEach((c) => c.close());
  });

  test('empty rooms are cleaned up', async () => {
    const { code, host } = await setupRoom(url, 1);
    host.close();
    await sleep(TIMING.lobbyGraceMs + 100);
    assert.equal(game.manager.get(code), undefined);
  });
});

function normalize(s) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}
