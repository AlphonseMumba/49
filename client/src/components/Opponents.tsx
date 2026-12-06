import { cx } from '../lib/cx';
import { opponentsInPlayOrder } from '../lib/seats';
import type { GameView } from '../net/types';

interface Props {
  game: GameView;
  myId: string;
  /** L'hôte peut exclure un joueur qui semble absent. */
  isHost?: boolean;
  onKick?: (playerId: string) => void;
}

export function Opponents({ game, myId, isHost, onKick }: Props) {
  const others = opponentsInPlayOrder(game.players, myId);
  if (others.length === 0) return null;
  return (
    <section aria-label="Adversaires, dans l'ordre de jeu" className="px-3">
      <p className="mb-1 text-center text-[10px] font-bold uppercase tracking-[0.25em] text-on-surface-variant">
        Ordre de jeu <span aria-hidden>↺</span> anti-horaire
      </p>
      <ul className="no-scrollbar flex snap-x gap-2 overflow-x-auto pb-1 md:flex-wrap md:justify-center">
        {others.map((p) => {
          const out = p.status !== 'active';
          const current = game.currentPlayerId === p.playerId;
          return (
            <li
              key={p.playerId}
              className={cx(
                'flex w-[104px] shrink-0 snap-start flex-col items-center gap-1 rounded-xl border px-2 py-2 text-center',
                current ? 'border-primary bg-surface-high shadow-[0_0_14px_rgba(242,202,80,0.35)]' : 'border-outline-variant bg-surface-container',
                out && 'opacity-55',
              )}
            >
              <span
                className={cx(
                  'flex h-9 w-9 items-center justify-center rounded-full font-serif text-lg font-bold',
                  current ? 'bg-primary text-on-primary' : 'bg-surface-highest text-primary',
                )}
                aria-hidden
              >
                {p.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="w-full truncate text-xs font-bold">{p.name}</span>
              {p.isBot && <span className="rounded bg-surface-highest px-1.5 text-[10px] font-bold tracking-wider text-on-surface-variant">BOT</span>}
              {out ? (
                <span className="text-[11px] font-bold text-error">✕ Éliminé</span>
              ) : (
                <span className="flex items-center gap-1" aria-label={`${p.handCount} cartes en main`}>
                  {Array.from({ length: p.handCount }).map((_, i) => (
                    <span key={i} className="h-3 w-2 rounded-[2px] border border-primary-container bg-surface-highest" />
                  ))}
                </span>
              )}
              {current && !out && <span className="text-[11px] font-bold text-primary">{p.idle ? 'Semble absent…' : 'Réfléchit…'}</span>}
              {!out && !p.connected && <span className="text-[11px] text-secondary">Hors ligne</span>}
              {isHost && onKick && !p.isBot && !out && p.idle && (
                <button
                  type="button"
                  onClick={() => onKick(p.playerId)}
                  className="mt-1 min-h-9 rounded-md border border-error px-2 text-[11px] font-bold text-error hover:bg-error-container hover:text-white"
                >
                  Exclure
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
