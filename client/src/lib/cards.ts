import type { Card, Suit } from '../net/types';

export const MAX_TOTAL = 49;
export const JOKER_MIN = 0;
export const JOKER_MAX = 49;

const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAME: Record<Suit, string> = { S: 'pique', H: 'cœur', D: 'carreau', C: 'trèfle' };

export const suitSymbol = (s: Suit | null): string => (s ? SUIT_SYMBOL[s] : '★');
export const isRedSuit = (s: Suit | null): boolean => s === 'H' || s === 'D';
export const rankLabel = (c: Card): string => (c.rank === 'JOKER' ? 'Joker' : c.rank === 1 ? 'As' : String(c.rank));

/** « 8 de pique », « As de cœur », « Joker ». */
export function cardName(c: Card): string {
  if (c.rank === 'JOKER') return 'Joker';
  return `${c.rank === 1 ? 'As' : c.rank} de ${SUIT_NAME[c.suit as Suit]}`;
}

/** Libellé court de l'effet, affiché sur la carte. */
export function effectLabel(c: Card): string {
  if (c.rank === 'JOKER') return '0 à 49';
  if (c.rank === 9) return 'Maintien';
  if (c.rank === 10) return '−10';
  return `+${c.rank}`;
}

/**
 * Nouveau total après une carte. Même règle que le moteur du serveur
 * (test de parité sur les 42 cartes × 50 totaux). Peut dépasser 49 : c'est un crash.
 */
export function previewTotal(total: number, card: Card, jokerValue?: number): number {
  if (card.rank === 'JOKER') return jokerValue ?? total;
  if (card.rank === 9) return total;
  if (card.rank === 10) return Math.max(0, total - 10);
  return total + card.rank;
}

export const wouldCrash = (total: number, card: Card): boolean =>
  card.rank !== 'JOKER' && previewTotal(total, card) > MAX_TOTAL;

/** Formule lisible : « 46 + 4 = 50 », « 46 − 10 = 36 », « 46 inchangé ». */
export function formula(total: number, card: Card, jokerValue?: number): string {
  const next = previewTotal(total, card, jokerValue);
  if (card.rank === 'JOKER') return jokerValue === undefined ? `${total} → ?` : `${total} → ${next}`;
  if (card.rank === 9) return `${total} inchangé`;
  if (card.rank === 10) return total < 10 ? `${total} → 0` : `${total} − 10 = ${next}`;
  return `${total} + ${card.rank} = ${next}`;
}
