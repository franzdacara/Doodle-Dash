import { copyText } from '../lib/hooks.js';
import { inviteLink, leaveRoom } from '../lib/socket.js';
import { useStore } from '../lib/store.js';
import { LinkIcon, LogoutIcon, MuteIcon, VolumeIcon } from './Icons.jsx';

export function InviteButton({ compact = false, className = '' }) {
  const code = useStore((s) => s.code);
  const showToast = useStore((s) => s.showToast);

  async function share() {
    const url = inviteLink(code);
    // Phones get the native share sheet; desktops copy to the clipboard.
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: 'Join my drawing game!', url });
        return;
      } catch {
        /* cancelled, fall back to copy */
      }
    }
    const ok = await copyText(url);
    showToast(ok ? 'Invite link copied! Paste it to your friends.' : url, ok ? 'success' : 'info');
  }

  return (
    <button type="button" onClick={share} className={`${compact ? 'btn-ghost px-3 py-2' : 'btn-accent'} ${className}`} title="Copy invite link">
      <LinkIcon size={18} />
      {compact ? <span className="font-display tracking-widest">{code}</span> : 'Copy invite link'}
    </button>
  );
}

export function SoundToggle() {
  const muted = useStore((s) => s.muted);
  const toggle = useStore((s) => s.toggleMuted);
  return (
    <button type="button" onClick={toggle} className="btn-ghost px-2.5 py-2" aria-label={muted ? 'Unmute sounds' : 'Mute sounds'} title={muted ? 'Unmute' : 'Mute'}>
      {muted ? <MuteIcon size={18} /> : <VolumeIcon size={18} />}
    </button>
  );
}

export function LeaveButton() {
  return (
    <button
      type="button"
      onClick={() => {
        if (window.confirm('Leave this room?')) leaveRoom();
      }}
      className="btn-ghost px-2.5 py-2 text-rose-600"
      aria-label="Leave room"
      title="Leave room"
    >
      <LogoutIcon size={18} />
    </button>
  );
}
