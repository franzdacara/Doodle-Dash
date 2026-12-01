export default function Avatar({ name, color, size = 32, className = '' }) {
  const initial = [...(name || '?').trim()][0]?.toUpperCase() ?? '?';
  return (
    <span
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-display font-semibold text-white ring-2 ring-white/70 ${className}`}
      style={{ width: size, height: size, background: color || '#6366f1', fontSize: size * 0.45 }}
      aria-hidden
    >
      {initial}
    </span>
  );
}
