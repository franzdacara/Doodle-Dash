import { APP_NAME } from '../config.js';

const LETTER_COLORS = ['#fde047', '#f472b6', '#60a5fa', '#4ade80', '#fb923c', '#c084fc'];

export default function Logo({ size = 'lg' }) {
  const cls = size === 'lg' ? 'text-5xl sm:text-6xl' : 'text-2xl';
  let i = 0;
  return (
    <h1 className={`font-display font-bold tracking-tight drop-shadow-[0_3px_0_rgba(0,0,0,0.35)] ${cls}`} aria-label={APP_NAME}>
      {[...APP_NAME].map((ch, idx) =>
        ch === ' ' ? (
          <span key={idx}>&nbsp;</span>
        ) : (
          <span
            key={idx}
            className="inline-block"
            style={{ color: LETTER_COLORS[i++ % LETTER_COLORS.length], transform: `rotate(${((idx % 3) - 1) * 3}deg)` }}
          >
            {ch}
          </span>
        ),
      )}
    </h1>
  );
}
