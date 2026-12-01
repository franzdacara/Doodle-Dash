import Game from './components/Game.jsx';
import Home from './components/Home.jsx';
import Lobby from './components/Lobby.jsx';
import Toast from './components/Toast.jsx';
import { useStore } from './lib/store.js';
import './lib/socket.js';

export default function App() {
  const screen = useStore((s) => s.screen);
  const phase = useStore((s) => s.game?.phase);
  const connection = useStore((s) => s.connection);

  let view = <Home />;
  if (screen === 'room' && phase) view = phase === 'lobby' ? <Lobby /> : <Game />;

  return (
    <>
      {view}
      <Toast />
      {connection !== 'connected' && screen === 'room' && (
        <div className="fixed inset-x-0 bottom-4 z-50 mx-auto w-fit rounded-full bg-rose-600 px-4 py-2 font-display text-sm font-semibold text-white shadow-lg">
          Connection lost. Reconnecting…
        </div>
      )}
    </>
  );
}
