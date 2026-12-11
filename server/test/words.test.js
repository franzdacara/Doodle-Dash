import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Room } from '../src/Room.js';
import { normalizeGuess } from '../src/util.js';
import { DEFAULT_WORDS, LEVELS, WORDS_BY_LEVEL, levelForRound } from '../src/words.js';

const plan = (rounds) => Array.from({ length: rounds }, (_, i) => levelForRound(i + 1, rounds));

test('difficulty ramps from easy to hard across the rounds', () => {
  assert.deepEqual(plan(1), ['easy']);
  assert.deepEqual(plan(2), ['easy', 'hard']);
  assert.deepEqual(plan(3), ['easy', 'medium', 'hard']);
  assert.deepEqual(plan(6), ['easy', 'easy', 'medium', 'medium', 'hard', 'hard']);
  for (let rounds = 2; rounds <= 10; rounds++) {
    const p = plan(rounds);
    assert.equal(p[0], 'easy');
    assert.equal(p.at(-1), 'hard');
    // never goes back down
    for (let i = 1; i < p.length; i++) assert.ok(LEVELS.indexOf(p[i]) >= LEVELS.indexOf(p[i - 1]));
  }
});

test('word levels do not overlap and together form the default list', () => {
  const seen = new Map();
  for (const level of LEVELS) {
    assert.ok(WORDS_BY_LEVEL[level].length >= 100, `${level} has enough words for a big lobby`);
    for (const w of WORDS_BY_LEVEL[level]) {
      const k = normalizeGuess(w);
      assert.ok(!seen.has(k), `"${w}" is in both ${seen.get(k)} and ${level}`);
      seen.set(k, level);
    }
  }
  assert.equal(seen.size, DEFAULT_WORDS.length);
});

function roomWith(settings) {
  const room = new Room({ io: {}, code: 'TEST' });
  room.settings = { ...room.settings, ...settings };
  return room;
}

test('each round offers words from its level', () => {
  const room = roomWith({ rounds: 3, difficulty: 'ramp', wordChoices: 5 });
  for (const [round, level] of [[1, 'easy'], [2, 'medium'], [3, 'hard']]) {
    room.round = round;
    for (let i = 0; i < 20; i++) {
      for (const w of room.pickWords(5)) assert.ok(WORDS_BY_LEVEL[level].includes(w), `round ${round}: "${w}" is not ${level}`);
    }
  }
  assert.deepEqual(room.publicSettings().levelPlan, ['easy', 'medium', 'hard']);
});

test('fixed, mixed and custom-only difficulty', () => {
  const hard = roomWith({ rounds: 3, difficulty: 'hard' });
  hard.round = 1;
  assert.ok(hard.pickWords(3).every((w) => WORDS_BY_LEVEL.hard.includes(w)));

  const mixed = roomWith({ rounds: 3, difficulty: 'mixed' });
  mixed.round = 1;
  assert.equal(mixed.wordPool().length, DEFAULT_WORDS.length);
  assert.deepEqual(mixed.publicSettings().levelPlan, [null, null, null]);

  const custom = roomWith({ rounds: 2, difficulty: 'ramp', customOnly: true, customWords: ['alpha', 'bravo', 'charlie'] });
  custom.round = 2;
  assert.deepEqual(custom.wordPool(), ['alpha', 'bravo', 'charlie']);
  assert.deepEqual(custom.publicSettings().levelPlan, [null, null]);
});

test('custom words still appear alongside levelled words', () => {
  const room = roomWith({ rounds: 3, difficulty: 'ramp', customWords: ['office party'] });
  room.round = 3;
  const words = room.pickWords(3);
  assert.ok(words.includes('office party'));
  assert.ok(words.filter((w) => w !== 'office party').every((w) => WORDS_BY_LEVEL.hard.includes(w)));
});
