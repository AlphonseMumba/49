import type { GameState } from './types.js';
import { RULES } from './engine.js';

/** Invariants d'une partie réelle (42 cartes). À ne pas appeler sur des états fabriqués à la main. */
export function assertInvariants(s: GameState): void {
  const fail = (m: string): never => {
    throw new Error(`Invariant violé : ${m}`);
  };
  if (!Number.isInteger(s.total) || s.total < 0 || s.total > RULES.MAX_TOTAL) fail(`total ${s.total}`);

  const all = [...s.drawPile, ...s.discardPile, ...s.players.flatMap((p) => p.hand)];
  if (all.length !== RULES.DECK_SIZE) fail(`${all.length} cartes au lieu de 42`);
  if (new Set(all.map((c) => c.id)).size !== RULES.DECK_SIZE) fail('carte en double');

  for (const p of s.players) {
    if (p.status === 'active' && p.hand.length !== RULES.HAND_SIZE) fail(`${p.id} a ${p.hand.length} cartes`);
    if (p.status !== 'active' && p.hand.length !== 0) fail(`${p.id} éliminé avec des cartes en main`);
  }

  const active = s.players.filter((p) => p.status === 'active');
  if (s.status === 'playing') {
    if (active.length < 2) fail('moins de 2 joueurs actifs en cours de partie');
    if (s.players[s.currentIndex].status !== 'active') fail('le joueur courant n\'est pas actif');
  } else if (active.length !== 1 || s.winnerId !== active[0].id) {
    fail('partie finie sans vainqueur unique');
  }
}
