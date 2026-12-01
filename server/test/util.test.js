import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DrawingState } from '../src/drawing.js';
import { TokenBucket } from '../src/RateLimiter.js';
import { levenshtein, normalizeGuess, sanitizeName, sanitizeWord } from '../src/util.js';

test('normalizeGuess ignores case, accents, spacing and punctuation', () => {
  assert.equal(normalizeGuess('  Ice-Cream! '), 'icecream');
  assert.equal(normalizeGuess('Crème brûlée'), 'cremebrulee');
  assert.equal(normalizeGuess('猫'), '猫'); // non-latin custom words still compare
});

test('levenshtein with early exit', () => {
  assert.equal(levenshtein('apple', 'apple'), 0);
  assert.equal(levenshtein('apple', 'appel'), 2);
  assert.equal(levenshtein('apple', 'aple'), 1);
  assert.ok(levenshtein('apple', 'zebra', 2) > 2);
});

test('sanitizers', () => {
  assert.equal(sanitizeName('  ‮evil\u0000  name  '), 'evil name');
  assert.equal(sanitizeName(''), 'Player');
  assert.equal(sanitizeName('x'.repeat(50)).length, 20);
  assert.equal(sanitizeWord('<b>pizza</b>'), 'bpizzab');
  assert.equal(sanitizeWord('a'), null);
  assert.equal(sanitizeWord("jack-o'-lantern"), "jack-o'-lantern");
});

test('token bucket allows a burst then throttles', () => {
  const b = new TokenBucket(3, 1);
  const t = Date.now();
  assert.ok(b.take(1, t) && b.take(1, t) && b.take(1, t));
  assert.equal(b.take(1, t), false);
  assert.ok(b.msUntil(1, t) > 0);
  assert.ok(b.take(1, t + 1000));
});

test('drawing state validates, clamps and supports undo/clear', () => {
  const d = new DrawingState();
  assert.equal(d.apply('nope'), null);
  assert.equal(d.apply([[1, 2, 2]]), null, 'points without an open stroke are rejected');

  const out = d.apply([
    [0, '#FF0000', 999, 10, 10],
    [1, 5, 5, 1.5, 2], // non-integer -> whole op rejected
    [1, 5, 5, 10000, 0], // huge delta gets clamped to the canvas margin
    [2],
  ]);
  assert.deepEqual(out[0], [0, '#ff0000', 48, 10, 10]);
  assert.equal(out.length, 3);
  assert.deepEqual(out[1], [1, 5, 5, 864 - 15, 0]);
  assert.deepEqual(d.actions[0].p, [10, 10, 15, 15, 864, 15]);

  d.apply([[3, 100, 100, '#00ff00']]);
  assert.equal(d.actions.length, 2);
  d.apply([[4]]);
  assert.equal(d.actions.length, 1);
  assert.deepEqual(d.apply([[5]]), [[5]]);
  assert.equal(d.apply([[5]]), null, 'double clear is a no-op');
  assert.equal(d.actions.length, 2, 'clear is recorded so it can be undone');
  d.apply([[4]]);
  assert.deepEqual(d.actions.map((a) => a.t), ['s']);
});
