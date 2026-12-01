import { BRUSH_SIZES, PALETTE } from '../config.js';
import { drawOp } from '../lib/socket.js';
import { BucketIcon, EraserIcon, PencilIcon, TrashIcon, UndoIcon } from './Icons.jsx';

const TOOLS = [
  ['brush', 'Brush (B)', PencilIcon],
  ['eraser', 'Eraser (E)', EraserIcon],
  ['fill', 'Fill bucket (F)', BucketIcon],
];

export const undo = () => drawOp([4]);
export const clearCanvas = () => drawOp([5]);

export default function Toolbar({ tool, setTool, color, setColor, size, setSize }) {
  return (
    <div className="card flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-3 py-2" role="toolbar" aria-label="Drawing tools">
      <div className="grid grid-cols-11 gap-1" role="radiogroup" aria-label="Colour">
        {PALETTE.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={color === c}
            aria-label={c}
            onClick={() => {
              setColor(c);
              if (tool === 'eraser') setTool('brush');
            }}
            className={`h-6 w-6 rounded-md ring-1 ring-black/15 transition sm:h-7 sm:w-7 ${color === c && tool !== 'eraser' ? 'z-10 scale-110 ring-[3px] ring-indigo-500' : 'hover:scale-105'}`}
            style={{ background: c }}
          />
        ))}
      </div>

      <div className="flex items-center gap-1" role="radiogroup" aria-label="Brush size">
        {BRUSH_SIZES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={size === s}
            aria-label={`Size ${s}`}
            onClick={() => setSize(s)}
            className={`flex h-9 w-9 items-center justify-center rounded-lg transition ${size === s ? 'bg-indigo-100 ring-2 ring-indigo-500' : 'hover:bg-slate-100'}`}
          >
            <span className="rounded-full bg-ink" style={{ width: Math.max(4, s * 0.8), height: Math.max(4, s * 0.8), background: tool === 'eraser' ? '#94a3b8' : color }} />
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1">
        {TOOLS.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tool === id}
            aria-label={label}
            title={label}
            onClick={() => setTool(id)}
            className={`flex h-9 w-9 items-center justify-center rounded-lg transition ${tool === id ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            <Icon />
          </button>
        ))}
        <span className="mx-1 h-6 w-px bg-slate-200" />
        <button type="button" onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100">
          <UndoIcon />
        </button>
        <button type="button" onClick={clearCanvas} title="Clear canvas (undoable)" aria-label="Clear canvas" className="flex h-9 w-9 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50">
          <TrashIcon />
        </button>
      </div>
    </div>
  );
}
