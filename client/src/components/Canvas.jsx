import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRole } from '../lib/hooks.js';
import { clampX, clampY, engine, H, W } from '../lib/drawing.js';
import { drawOp } from '../lib/socket.js';
import { useStore } from '../lib/store.js';
import CanvasOverlay from './CanvasOverlay.jsx';

const MIN_STEP_SQ = 4; // ignore pointer jitter under 2 logical px

function brushCursor(diameter, color) {
  const d = Math.max(4, Math.min(120, diameter));
  const s = Math.ceil(d + 4);
  const c = s / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><circle cx="${c}" cy="${c}" r="${d / 2}" fill="${color}" fill-opacity="0.35" stroke="#000" stroke-opacity="0.6"/><circle cx="${c}" cy="${c}" r="${d / 2 - 1}" fill="none" stroke="#fff" stroke-opacity="0.8"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${c} ${c}, crosshair`;
}

/** Largest 4:3 box that fits in the stage. */
function useFitBox(ref) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => {
      const { clientWidth: cw, clientHeight: ch } = el;
      const w = Math.min(cw, (ch * W) / H);
      setBox({ w: Math.floor(w), h: Math.floor((w * H) / W) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

export default function Canvas({ tool, color, size }) {
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const stroke = useRef(null);
  const box = useFitBox(stageRef);
  const phase = useStore((s) => s.game.phase);
  const { isDrawer } = useRole();
  const canDraw = isDrawer && phase === 'drawing';

  useEffect(() => {
    const canvas = canvasRef.current;
    engine.attach(canvas);
    return () => engine.detach(canvas);
  }, []);

  // Turn ended mid-stroke: drop the pointer state.
  useEffect(() => {
    if (!canDraw) stroke.current = null;
  }, [canDraw]);

  const toLogical = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return [
      clampX(Math.round(((e.clientX - rect.left) * W) / rect.width)),
      clampY(Math.round(((e.clientY - rect.top) * H) / rect.height)),
    ];
  };

  const onPointerDown = (e) => {
    if (!canDraw || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    const [x, y] = toLogical(e);
    if (tool === 'fill') {
      if (x >= 0 && y >= 0 && x < W && y < H) drawOp([3, x, y, color]);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    stroke.current = { id: e.pointerId, x, y };
    drawOp([0, tool === 'eraser' ? '#ffffff' : color, size, x, y]);
  };

  const onPointerMove = (e) => {
    const s = stroke.current;
    if (!s || s.id !== e.pointerId) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const samples = events.length ? events : [e];
    const op = [1];
    for (const ev of samples) {
      const [x, y] = toLogical(ev);
      const dx = x - s.x;
      const dy = y - s.y;
      if (dx * dx + dy * dy < MIN_STEP_SQ) continue;
      op.push(dx, dy);
      s.x = x;
      s.y = y;
    }
    if (op.length > 1) drawOp(op);
  };

  const endStroke = (e) => {
    const s = stroke.current;
    if (!s || s.id !== e.pointerId) return;
    stroke.current = null;
    drawOp([2]);
  };

  const scale = box.w / W;
  const cursor = !canDraw ? 'default' : tool === 'fill' ? 'cell' : brushCursor(size * scale, tool === 'eraser' ? '#ffffff' : color);

  return (
    <div ref={stageRef} className="relative aspect-[4/3] w-full lg:aspect-auto lg:min-h-0 lg:flex-1">
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-white shadow-xl shadow-black/30" style={{ width: box.w, height: box.h }}>
        <canvas
          ref={canvasRef}
          className="block h-full w-full touch-none select-none"
          style={{ cursor }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          onLostPointerCapture={endStroke}
          onContextMenu={(e) => canDraw && e.preventDefault()}
          aria-label={canDraw ? 'Drawing canvas: draw your word here' : 'Drawing canvas'}
        />
        <CanvasOverlay />
      </div>
    </div>
  );
}
