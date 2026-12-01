/**
 * Drawing protocol + authoritative drawing history for the current turn.
 *
 * All coordinates live in a fixed logical space (800x600), quantised to
 * integers, so every client renders the exact same picture regardless of
 * screen size. The drawer batches ops (~30/s) and the server relays them.
 *
 * Wire ops (compact arrays, no keys):
 *   [0, color, size, x, y]        begin stroke at absolute (x, y)
 *   [1, dx1, dy1, dx2, dy2, ...]  extend current stroke by point deltas
 *   [2]                           end stroke
 *   [3, x, y, color]              flood fill at (x, y)
 *   [4]                           undo last action
 *   [5]                           clear canvas (undoable)
 *
 * Point deltas are typically 1-2 characters each in JSON, which keeps a busy
 * drawer around ~0.5 KB/s per recipient.
 *
 * History actions (sent to late joiners):
 *   { t: 's', c: color, w: size, p: [x0, y0, x1, y1, ...] }
 *   { t: 'f', c: color, x, y }
 *   { t: 'c' }   (clear)
 */

export const CANVAS_W = 800;
export const CANVAS_H = 600;
// Strokes may wander slightly off-canvas so lines exiting an edge look natural.
const MARGIN = 64;
const MIN_SIZE = 1;
const MAX_SIZE = 48;
const HEX = /^#[0-9a-f]{6}$/i;

export const LIMITS = {
  opsPerBatch: 128,
  valuesPerPointOp: 1024, // 512 points
  pointsPerTurn: 80_000,
  actionsPerTurn: 4_000,
};

const isInt = Number.isInteger;
const clampX = (x) => Math.min(CANVAS_W + MARGIN, Math.max(-MARGIN, x));
const clampY = (y) => Math.min(CANVAS_H + MARGIN, Math.max(-MARGIN, y));

export class DrawingState {
  constructor() {
    this.reset();
  }

  reset() {
    this.actions = [];
    this.current = null; // stroke currently being drawn (also last in actions)
    this.points = 0;
  }

  snapshot() {
    return { actions: this.actions, open: this.current !== null };
  }

  /** Validates + applies a batch. Returns the sanitised ops to relay, or null. */
  apply(ops) {
    if (!Array.isArray(ops) || ops.length === 0 || ops.length > LIMITS.opsPerBatch) return null;
    const out = [];
    for (const op of ops) {
      const res = this.#applyOne(op);
      if (res) out.push(res);
    }
    return out.length ? out : null;
  }

  #applyOne(op) {
    if (!Array.isArray(op)) return null;
    switch (op[0]) {
      case 0: {
        const [, color, size, x, y] = op;
        if (typeof color !== 'string' || !HEX.test(color) || !isInt(size) || !isInt(x) || !isInt(y)) return null;
        if (this.actions.length >= LIMITS.actionsPerTurn || this.points >= LIMITS.pointsPerTurn) return null;
        const w = Math.min(MAX_SIZE, Math.max(MIN_SIZE, size));
        const c = color.toLowerCase();
        const px = clampX(x);
        const py = clampY(y);
        this.current = { t: 's', c, w, p: [px, py] };
        this.actions.push(this.current);
        this.points += 1;
        return [0, c, w, px, py];
      }
      case 1: {
        const cur = this.current;
        const n = op.length - 1;
        if (!cur || n < 2 || n % 2 !== 0 || n > LIMITS.valuesPerPointOp) return null;
        if (this.points + n / 2 > LIMITS.pointsPerTurn) return null;
        for (let i = 1; i < op.length; i++) if (!isInt(op[i])) return null;
        let lx = cur.p[cur.p.length - 2];
        let ly = cur.p[cur.p.length - 1];
        const out = [1];
        for (let i = 1; i < op.length; i += 2) {
          const nx = clampX(lx + op[i]);
          const ny = clampY(ly + op[i + 1]);
          out.push(nx - lx, ny - ly);
          cur.p.push(nx, ny);
          lx = nx;
          ly = ny;
        }
        this.points += n / 2;
        return out;
      }
      case 2:
        if (!this.current) return null;
        this.current = null;
        return [2];
      case 3: {
        const [, x, y, color] = op;
        if (!isInt(x) || !isInt(y) || typeof color !== 'string' || !HEX.test(color)) return null;
        if (x < 0 || y < 0 || x >= CANVAS_W || y >= CANVAS_H) return null;
        if (this.actions.length >= LIMITS.actionsPerTurn) return null;
        this.current = null;
        const c = color.toLowerCase();
        this.actions.push({ t: 'f', c, x, y });
        return [3, x, y, c];
      }
      case 4: {
        this.current = null;
        const last = this.actions.pop();
        if (!last) return null;
        if (last.t === 's') this.points -= last.p.length / 2;
        return [4];
      }
      case 5: {
        // Clear is recorded (not a reset) so it can be undone like anything else.
        const last = this.actions.at(-1);
        if (!last || last.t === 'c' || this.actions.length >= LIMITS.actionsPerTurn) return null;
        this.current = null;
        this.actions.push({ t: 'c' });
        return [5];
      }
      default:
        return null;
    }
  }
}
