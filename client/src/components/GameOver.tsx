import { motion } from 'framer-motion';
import { useGame } from '../game';

const REASONS = { over49: 'a dépassé 49', timeout: 'absent trop longtemps', disconnect: 'déconnecté', kicked: 'exclu par l\'hôte' } as const;

export function GameOver({ openRules }: { openRules: () => void }) {
  const game = useGame((s) => s.game)!;
  const table = useGame((s) => s.table)!;
  const me = useGame((s) => s.session)!;
  const over = useGame((s) => s.gameOver);
  const eliminations = useGame((s) => s.eliminations);
  const startGame = useGame((s) => s.startGame);
  const leaveTable = useGame((s) => s.leaveTable);

  const winnerId = over?.winnerId ?? game.winnerId;
  if (!winnerId) return null;
  const nameOf = (id: string) => game.players.find((p) => p.playerId === id)?.name ?? 'Un joueur';
  const iWon = winnerId === me.playerId;
  const isHost = table.hostId === me.playerId;
  // 2e = dernier éliminé, et ainsi de suite.
  const ranking = [...eliminations].reverse();

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-30 flex items-end justify-center bg-black/80 p-3 sm:items-center">
      <div role="dialog" aria-modal="true" aria-labelledby="over-title" className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-primary-container bg-surface-container p-5 text-center shadow-2xl">
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-on-surface-variant">Partie terminée</p>
        <h2 id="over-title" className="mt-1 font-serif text-4xl font-bold text-primary">
          {iWon ? 'Victoire !' : `${nameOf(winnerId)} gagne`}
        </h2>
        <p className="mt-1 text-sm text-on-surface-variant">{iWon ? 'Le dernier en lice, c\'est vous. +1 victoire.' : 'Le dernier joueur en lice remporte la partie.'}</p>

        <ol className="mt-4 space-y-2 text-left">
          <li className="flex items-center justify-between rounded-lg border border-primary bg-surface-high px-3 py-2">
            <span className="font-bold">
              <span className="mr-2 text-primary">1.</span>
              {nameOf(winnerId)}
            </span>
            <span className="text-xs font-bold text-primary">Vainqueur</span>
          </li>
          {ranking.map((e, i) => (
            <li key={e.playerId} className="flex items-center justify-between rounded-lg bg-surface-low px-3 py-2">
              <span>
                <span className="mr-2 text-on-surface-variant">{i + 2}.</span>
                {nameOf(e.playerId)}
              </span>
              <span className="text-xs text-on-surface-variant">
                tour {e.turn} : {REASONS[e.reason]}
                {e.reason === 'over49' && e.attempted ? ` (${e.attempted})` : ''}
              </span>
            </li>
          ))}
        </ol>

        <p className="mt-4 text-xs text-on-surface-variant">
          Victoires de la table : {table.members.map((m) => `${m.name} ${m.wins}`).join(' · ')}
        </p>

        {isHost ? (
          <button type="button" onClick={() => void startGame()} className="mt-4 min-h-14 w-full rounded-lg bg-primary text-lg font-bold text-on-primary hover:bg-primary-container">
            Nouvelle partie
          </button>
        ) : (
          <p role="status" className="mt-4 rounded-lg bg-surface-lowest px-4 py-3 text-sm">
            En attente de l'hôte pour lancer la nouvelle partie. Le vainqueur commencera.
          </p>
        )}
        {isHost && <p className="mt-2 text-xs text-on-surface-variant">Le vainqueur commence la partie suivante.</p>}
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={openRules} className="min-h-12 flex-1 rounded-lg border border-outline-variant text-sm font-bold">
            Règles
          </button>
          <button type="button" onClick={() => void leaveTable()} className="min-h-12 flex-1 rounded-lg border border-outline-variant text-sm font-bold">
            Quitter la table
          </button>
        </div>
      </div>
    </motion.div>
  );
}
