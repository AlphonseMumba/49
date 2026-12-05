import { useStore } from 'zustand';
import { createGameStore, type GameStoreState } from './store';

/** Une session par onglet : l'actualisation de la page reprend la partie, un 2e onglet est un 2e joueur. */
export const gameStore = createGameStore({ storage: window.sessionStorage });

export function useGame<T>(selector: (s: GameStoreState) => T): T {
  return useStore(gameStore, selector);
}
