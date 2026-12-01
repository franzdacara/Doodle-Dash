import { useStore } from '../lib/store.js';

export default function Toast() {
  const toast = useStore((s) => s.toast);
  if (!toast) return null;
  const tone = toast.tone === 'error' ? 'bg-rose-600' : toast.tone === 'success' ? 'bg-emerald-600' : 'bg-ink';
  return (
    <div
      key={toast.id}
      role="status"
      className={`fixed inset-x-0 top-4 z-50 mx-auto w-fit max-w-[90vw] animate-pop rounded-xl px-4 py-2.5 font-display font-medium text-white shadow-xl ${tone}`}
    >
      {toast.text}
    </div>
  );
}
