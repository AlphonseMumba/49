import { useEffect, useState } from 'react';
import { RulesModal } from './components/Rules';
import { Toasts } from './components/Toasts';
import { gameStore, useGame } from './game';
import { Game } from './screens/Game';
import { Home } from './screens/Home';
import { Lobby } from './screens/Lobby';
import { Waiting } from './screens/Waiting';
import { selectPhase } from './store';

export default function App() {
  const phase = useGame((s) => selectPhase(s));
  const connection = useGame((s) => s.connection);
  const pending = useGame((s) => s.pendingCode);
  const [rulesOpen, setRulesOpen] = useState(false);

  // Au chargement : lien d'invitation (?table=CODE) et reprise de la session de l'onglet.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('table');
    if (code) {
      gameStore.getState().setPendingCode(code.trim().toUpperCase().slice(0, 6));
      window.history.replaceState({}, '', window.location.pathname);
    }
    void gameStore.getState().resume();
  }, []);

  // Invité par lien : on rejoint la table dès que le pseudo est choisi.
  useEffect(() => {
    if (phase === 'lobby' && connection === 'connected' && pending) {
      gameStore.getState().setPendingCode(null);
      void gameStore.getState().joinTable(pending);
    }
  }, [phase, connection, pending]);

  const openRules = () => setRulesOpen(true);
  return (
    <>
      {phase === 'login' && <Home openRules={openRules} />}
      {phase === 'lobby' && <Lobby openRules={openRules} />}
      {phase === 'waiting' && <Waiting openRules={openRules} />}
      {phase === 'game' && <Game openRules={openRules} />}
      {rulesOpen && <RulesModal onClose={() => setRulesOpen(false)} />}
      <Toasts />
    </>
  );
}
