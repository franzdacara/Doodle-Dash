export const APP_NAME = 'Doodle Dash';

export const AVATAR_COLORS = ['#6366f1', '#ec4899', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#0ea5e9', '#a855f7', '#ef4444', '#64748b'];

// Drawing palette (2 rows of 11).
export const PALETTE = [
  '#000000', '#4b5563', '#7f1d1d', '#dc2626', '#f97316', '#facc15', '#16a34a', '#0d9488', '#0ea5e9', '#1d4ed8', '#7c3aed',
  '#ffffff', '#9ca3af', '#92400e', '#f87171', '#fdba74', '#fde68a', '#86efac', '#5eead4', '#93c5fd', '#c084fc', '#f9a8d4',
];

export const BRUSH_SIZES = [3, 6, 12, 20, 32];

// Word difficulty setting (values match the server's settings.difficulty).
export const DIFFICULTY_OPTIONS = ['ramp', 'mixed', 'easy', 'medium', 'hard'];
export const DIFFICULTY_LABELS = { ramp: 'Easy → Hard', mixed: 'Mixed', easy: 'Easy only', medium: 'Medium only', hard: 'Hard only' };
export const LEVEL_LABELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

export const DRAW_TIMES = [30, 45, 60, 80, 100, 120, 150, 180, 240];

export const LEADERBOARD_SIZE = 10;
export const MAX_CHAT_MESSAGES = 150;
export const CHAT_MAX_LEN = 100;
