import { LEVEL_LABELS } from '../config.js';

const STYLES = {
  easy: 'bg-emerald-100 text-emerald-700',
  medium: 'bg-amber-100 text-amber-700',
  hard: 'bg-rose-100 text-rose-700',
};

/** Small coloured pill naming a word level ("Easy", "Medium", "Hard"). */
export default function LevelBadge({ level, compact = false, className = '' }) {
  if (!LEVEL_LABELS[level]) return null;
  return (
    <span
      className={`inline-block rounded-full py-0.5 leading-none font-bold tracking-wide uppercase ${compact ? 'px-1.5 text-[10px]' : 'px-2 text-[11px]'} ${STYLES[level]} ${className}`}
    >
      {LEVEL_LABELS[level]}
    </span>
  );
}
