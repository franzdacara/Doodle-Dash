import { useStore } from './store.js';

// Tiny WebAudio blips: no audio files to ship.
let ctx = null;
const lastPlayed = {};

const SOUNDS = {
  guessed: [[880, 0.06], [1320, 0.12]], // you got it
  other: [[660, 0.05]], // someone else got it
  turn: [[523, 0.08], [784, 0.14]], // drawing starts
  choose: [[784, 0.08], [988, 0.08], [1175, 0.14]], // your turn
  tick: [[1000, 0.03]],
  end: [[784, 0.1], [659, 0.1], [523, 0.22]],
  close: [[440, 0.07], [494, 0.07]],
};

export function play(name, minGapMs = 0) {
  if (useStore.getState().muted) return;
  const now = performance.now();
  if (minGapMs && now - (lastPlayed[name] ?? 0) < minGapMs) return;
  lastPlayed[name] = now;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    let t = ctx.currentTime;
    for (const [freq, dur] of SOUNDS[name] ?? []) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
      t += dur * 0.9;
    }
  } catch {
    /* audio not available */
  }
}
