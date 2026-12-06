import { useEffect } from 'react';
import { Button } from './Button';

/** Halo doré pulsant autour de l'écran : c'est à vous de jouer. Purement visuel, ignoré des lecteurs d'écran. */
export function TurnHalo({ active }: { active: boolean }) {
  if (!active) return null;
  return <div aria-hidden data-testid="turn-halo" className="halo pointer-events-none fixed inset-0 z-10" />;
}

/**
 * Sans décompte, le signal « à vous » est essentiel, y compris quand l'onglet est en arrière-plan :
 * le titre de l'onglet change et le téléphone vibre brièvement (si le navigateur l'autorise).
 */
export function useTurnAlert(myTurn: boolean): void {
  useEffect(() => {
    if (!myTurn) return;
    const previous = document.title;
    document.title = '🟡 À vous de jouer · Jeu 49';
    try {
      navigator.vibrate?.([120, 60, 120]);
    } catch {
      /* vibration indisponible : sans importance */
    }
    return () => {
      document.title = previous;
    };
  }, [myTurn]);
}

/** « Êtes-vous toujours là ? » : relance envoyée par le serveur après une longue inactivité. */
export function IdleDialog({ forfeitInMs, onStay }: { forfeitInMs: number; onStay: () => void }) {
  const minutes = Math.max(1, Math.round(forfeitInMs / 60_000));
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="idle-title" className="w-full max-w-sm rounded-2xl border border-primary bg-surface-container p-6 text-center shadow-2xl">
        <h2 id="idle-title" className="font-serif text-2xl font-bold text-primary">
          Êtes-vous toujours là ?
        </h2>
        <p className="mt-2 text-sm leading-6">
          La table attend votre coup depuis un moment. Sans réponse dans environ {minutes} minute{minutes > 1 ? 's' : ''}, vous serez éliminé pour ne pas bloquer
          la partie.
        </p>
        <Button size="lg" className="mt-5 w-full" onClick={onStay} autoFocus>
          Oui, je joue
        </Button>
      </div>
    </div>
  );
}
