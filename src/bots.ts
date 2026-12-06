import { RULES, computeNewTotal, createDeck } from './engine.js';
import type { Card, Move, Rng } from './types.js';
import type { BotLevel } from './serveur/protocole.js';

/**
 * Tout ce qu'un bot a le droit de savoir, exactement comme un joueur humain :
 * le total, sa propre main, le nombre d'adversaires. Jamais les mains adverses ni la pioche.
 * Le serveur construit cette vue : un bot ne peut pas tricher, même par erreur.
 */
export interface BotView {
  total: number;
  hand: readonly Card[];
  opponents: number;
}

const FULL_DECK = createDeck();
const isSpecial = (c: Card) => c.rank === 'JOKER' || c.rank === 9 || c.rank === 10;

interface Candidate {
  card: Card;
  move: Move;
  newTotal: number;
}

/** Tous les coups possibles : une carte = un coup ; un Joker = 50 coups (valeurs 0 à 49). */
function candidates(view: BotView): Candidate[] {
  const out: Candidate[] = [];
  for (const card of view.hand) {
    if (card.rank === 'JOKER') {
      for (let v = RULES.JOKER_MIN; v <= RULES.JOKER_MAX; v++) {
        out.push({ card, move: { cardId: card.id, jokerValue: v }, newTotal: v });
      }
    } else {
      out.push({ card, move: { cardId: card.id }, newTotal: computeNewTotal(view.total, card) });
    }
  }
  return out;
}

const pick = <T,>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)];

/** Probabilité qu'un adversaire (3 cartes tirées parmi les cartes que je ne vois pas) n'ait AUCUNE carte sûre à ce total. */
function crashProbability(unseen: readonly Card[], newTotal: number): number {
  const safe = unseen.filter((c) => isSpecial(c) || (c.rank as number) + newTotal <= RULES.MAX_TOTAL).length;
  const p = safe / unseen.length;
  return Math.pow(1 - p, RULES.HAND_SIZE);
}

/** Le Joker est précieux, le 10 et le 9 sauvent : on évite de les gaspiller sans gain réel. */
const SPEND_PENALTY = { joker: 0.3, ten: 0.12, nine: 0.08, number: 0 } as const;
function spendPenalty(c: Card): number {
  if (c.rank === 'JOKER') return SPEND_PENALTY.joker;
  if (c.rank === 10) return SPEND_PENALTY.ten;
  if (c.rank === 9) return SPEND_PENALTY.nine;
  return SPEND_PENALTY.number;
}

/**
 * Choisit un coup légal.
 * - easy : joue prudemment la plupart du temps, mais se trompe une fois sur quatre.
 * - normal : ne se met jamais en danger tant qu'un coup sûr existe, garde ses cartes spéciales.
 * - hard : cherche à placer le joueur suivant en difficulté en estimant ses chances d'avoir une carte sûre.
 */
export function chooseBotMove(view: BotView, level: BotLevel, rng: Rng): Move {
  const all = candidates(view);
  const safe = all.filter((c) => c.newTotal <= RULES.MAX_TOTAL);
  const randomJoker = (card: Card): Move =>
    card.rank === 'JOKER' ? { cardId: card.id, jokerValue: Math.floor(rng() * 50) } : { cardId: card.id };

  if (level === 'easy') {
    if (safe.length === 0 || rng() < 0.25) return randomJoker(pick(view.hand, rng)); // étourderie (ou coup forcé)
    const card = pick([...new Set(safe.map((c) => c.card))], rng);
    return randomJoker(card);
  }

  if (safe.length === 0) return randomJoker(pick(view.hand, rng)); // tous les coups mènent à l'élimination

  if (level === 'normal') {
    const plain = safe.filter((c) => !isSpecial(c.card));
    if (plain.length > 0) return pick(plain, rng).move;
    const spare = safe.filter((c) => c.card.rank !== 'JOKER');
    if (spare.length > 0) return pick(spare, rng).move; // 9 ou 10
    // Joker obligatoire : une valeur haute, sans excès.
    return { cardId: safe[0].card.id, jokerValue: 25 + Math.floor(rng() * 25) };
  }

  // hard
  const heldIds = new Set(view.hand.map((c) => c.id));
  const unseen = FULL_DECK.filter((c) => !heldIds.has(c.id));
  let best = safe[0];
  let bestScore = -Infinity;
  for (const c of safe) {
    const score = crashProbability(unseen, c.newTotal) - spendPenalty(c.card) + rng() * 0.02;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best.move;
}
