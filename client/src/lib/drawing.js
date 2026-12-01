/**
 * Client-side renderer for the shared canvas.
 *
 * Everything is drawn in a fixed logical 800x600 space onto a fixed-size
 * bitmap (SCALE x logical), so the fill bucket and undo replay produce the
 * same pixels on every client no matter their screen size. See
 * server/src/drawing.js for the wire format.
 */
export const W = 800;
export const H = 600;
export const SCALE = 1.5; // bitmap = 1200x900: crisp on large screens, fast to flood-fill
const MARGIN = 64;
const BG = '#ffffff';
const FILL_TOLERANCE = 40;

export const clampX = (x) => Math.min(W + MARGIN, Math.max(-MARGIN, x));
export const clampY = (y) => Math.min(H + MARGIN, Math.max(-MARGIN, y));

const mid = (a, b) => (a + b) / 2;

class DrawingEngine {
  actions = [];
  current = null;
  canvas = null;
  ctx = null;

  attach(canvas) {
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.redraw();
  }

  detach(canvas) {
    if (this.canvas === canvas) {
      this.canvas = null;
      this.ctx = null;
    }
  }

  reset() {
    this.actions = [];
    this.current = null;
    this.redraw();
  }

  load({ actions, open }) {
    this.actions = actions.map((a) => (a.t === 's' ? { ...a, p: [...a.p] } : { ...a }));
    this.current = open && this.actions.at(-1)?.t === 's' ? this.actions.at(-1) : null;
    this.redraw();
  }

  applyOps(ops) {
    for (const op of ops) this.applyOp(op);
  }

  applyOp(op) {
    switch (op[0]) {
      case 0: {
        this.#closeCurrent();
        const s = { t: 's', c: op[1], w: op[2], p: [op[3], op[4]] };
        this.actions.push(s);
        this.current = s;
        this.#segment(s, 0);
        break;
      }
      case 1: {
        const s = this.current;
        if (!s) return;
        for (let i = 1; i < op.length; i += 2) {
          const n = s.p.length;
          s.p.push(s.p[n - 2] + op[i], s.p[n - 1] + op[i + 1]);
          this.#segment(s, s.p.length / 2 - 1);
        }
        break;
      }
      case 2:
        this.#closeCurrent();
        break;
      case 3: {
        this.#closeCurrent();
        const f = { t: 'f', x: op[1], y: op[2], c: op[3] };
        this.actions.push(f);
        this.#fill(f);
        break;
      }
      case 4:
        this.current = null;
        if (this.actions.pop()) this.redraw();
        break;
      case 5: {
        const last = this.actions.at(-1);
        if (!last || last.t === 'c') return;
        this.current = null;
        this.actions.push({ t: 'c' });
        this.#paintBackground();
        break;
      }
      default:
    }
  }

  #paintBackground() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  redraw() {
    if (!this.ctx) return;
    this.#paintBackground();
    // Nothing before the most recent clear is visible, so skip it.
    let start = 0;
    for (let i = this.actions.length - 1; i >= 0; i--) {
      if (this.actions[i].t === 'c') {
        start = i + 1;
        break;
      }
    }
    for (let i = start; i < this.actions.length; i++) {
      const a = this.actions[i];
      if (a.t === 's') this.#fullStroke(a, a !== this.current);
      else if (a.t === 'f') this.#fill(a);
    }
  }

  #closeCurrent() {
    if (this.current) this.#tail(this.current);
    this.current = null;
  }

  #prep(s) {
    const ctx = this.ctx;
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.strokeStyle = s.c;
    ctx.fillStyle = s.c;
    ctx.lineWidth = s.w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    return ctx;
  }

  /**
   * Incremental smoothing: each new point k draws a quadratic curve from the
   * midpoint of (k-2, k-1) to the midpoint of (k-1, k), controlled by k-1.
   */
  #segment(s, k) {
    if (!this.ctx) return;
    const ctx = this.#prep(s);
    const p = s.p;
    if (k === 0) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], s.w / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const x1 = p[2 * k - 2], y1 = p[2 * k - 1], x2 = p[2 * k], y2 = p[2 * k + 1];
    ctx.beginPath();
    if (k === 1) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(mid(x1, x2), mid(y1, y2));
    } else {
      const x0 = p[2 * k - 4], y0 = p[2 * k - 3];
      ctx.moveTo(mid(x0, x1), mid(y0, y1));
      ctx.quadraticCurveTo(x1, y1, mid(x1, x2), mid(y1, y2));
    }
    ctx.stroke();
  }

  #tail(s) {
    const n = s.p.length / 2 - 1;
    if (!this.ctx || n < 1) return;
    const ctx = this.#prep(s);
    const p = s.p;
    ctx.beginPath();
    ctx.moveTo(mid(p[2 * n - 2], p[2 * n]), mid(p[2 * n - 1], p[2 * n + 1]));
    ctx.lineTo(p[2 * n], p[2 * n + 1]);
    ctx.stroke();
  }

  /** Same geometry as the incremental path, but as one path (fast replay). */
  #fullStroke(s, withTail) {
    const ctx = this.#prep(s);
    const p = s.p;
    const n = p.length / 2 - 1;
    ctx.beginPath();
    ctx.arc(p[0], p[1], s.w / 2, 0, Math.PI * 2);
    ctx.fill();
    if (n < 1) return;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(mid(p[0], p[2]), mid(p[1], p[3]));
    for (let k = 2; k <= n; k++) {
      ctx.quadraticCurveTo(p[2 * k - 2], p[2 * k - 1], mid(p[2 * k - 2], p[2 * k]), mid(p[2 * k - 1], p[2 * k + 1]));
    }
    if (withTail) ctx.lineTo(p[2 * n], p[2 * n + 1]);
    ctx.stroke();
  }

  #fill(f) {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const w = this.canvas.width;
    const h = this.canvas.height;
    const img = ctx.getImageData(0, 0, w, h);
    if (floodFill(img, Math.floor(f.x * SCALE), Math.floor(f.y * SCALE), hexToRgb(f.c))) {
      ctx.putImageData(img, 0, 0);
    }
  }
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Scanline flood fill with colour tolerance, then a 1px dilation so the
 * anti-aliased fringe along stroke edges gets covered (no white halos).
 * Returns false when nothing changed.
 */
export function floodFill(img, sx, sy, [r, g, b]) {
  const { width: w, height: h, data } = img;
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return false;
  const s = (sy * w + sx) * 4;
  const tr = data[s], tg = data[s + 1], tb = data[s + 2], ta = data[s + 3];
  if (Math.abs(tr - r) < 3 && Math.abs(tg - g) < 3 && Math.abs(tb - b) < 3 && ta === 255) return false;

  const T = FILL_TOLERANCE;
  const match = (p) => {
    const i = p * 4;
    return (
      Math.abs(data[i] - tr) <= T &&
      Math.abs(data[i + 1] - tg) <= T &&
      Math.abs(data[i + 2] - tb) <= T &&
      Math.abs(data[i + 3] - ta) <= T
    );
  };

  const mask = new Uint8Array(w * h);
  const stack = [sx, sy];
  while (stack.length) {
    const y = stack.pop();
    let x = stack.pop();
    let p = y * w + x;
    while (x >= 0 && !mask[p] && match(p)) {
      x--;
      p--;
    }
    x++;
    p++;
    let up = false;
    let down = false;
    while (x < w && !mask[p] && match(p)) {
      mask[p] = 1;
      if (y > 0) {
        const q = p - w;
        const ok = !mask[q] && match(q);
        if (ok && !up) stack.push(x, y - 1);
        up = ok;
      }
      if (y < h - 1) {
        const q = p + w;
        const ok = !mask[q] && match(q);
        if (ok && !down) stack.push(x, y + 1);
        down = ok;
      }
      x++;
      p++;
    }
  }

  const paint = (p) => {
    const i = p * 4;
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  };
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    paint(p);
    const x = p % w;
    if (x > 0 && !mask[p - 1]) paint(p - 1);
    if (x < w - 1 && !mask[p + 1]) paint(p + 1);
    if (p >= w && !mask[p - w]) paint(p - w);
    if (p + w < mask.length && !mask[p + w]) paint(p + w);
  }
  return true;
}

// One engine for the whole app: ops can arrive before the <canvas> mounts.
export const engine = new DrawingEngine();
