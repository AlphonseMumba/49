import { randomInt } from 'node:crypto';
import type {
  Card,
  EngineErrorCode,
  GameEvent,
  GameState,
  Move,
  NumberRank,
  PlayResult,
  Rng,
  Suit,
} from './types.js';

/** Constantes de règles (section 7 du rapport). */
export const RULES = {
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 8,
  HAND_SIZE: 3,
  MAX_TOTAL: 49,
  JOKER_MIN: 0,
  JOKER_MAX: 49,
  TEN_VALUE: 10,
  DECK_SIZE: 42,
} as const;

export class EngineError extends Error {
  constructor(public readonly code: EngineErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'EngineError';
  }
}

/** Générateur aléatoire sûr pour le serveur (le mélange ne doit pas être prévisible). */
export const secureRng: Rng = () => randomInt(0, 2 ** 32) / 2 ** 32;

/** Générateur déterministe pour les tests et les simulations. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 42 cartes : As à 10 en 4 enseignes (40) + 2 Jokers. */
export function createDeck(): Card[] {
  const suits: Suit[] = ['S', 'H', 'D', 'C'];
  const deck: Card[] = [];
  for (const suit of suits) {
    for (let r = 1; r <= 10; r++) {
      deck.push({ id: `${r}${suit}`, rank: r as NumberRank, suit });
    }
  }
  deck.push({ id: 'JK1', rank: 'JOKER', suit: null }, { id: 'JK2', rank: 'JOKER', suit: null });
  return deck;
}

export function shuffle<T>(items: readonly T[], rng: Rng = secureRng): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface NewGameOptions {
  /** Ordre des sièges = ordre de jeu anti-horaire. Le mélange des sièges est à la charge du serveur. */
  playerIds: string[];
  /** Première partie : omis (tirage au sort). Parties suivantes : le vainqueur précédent. */
  firstPlayerId?: string;
  rng?: Rng;
}

export function newGame({ playerIds, firstPlayerId, rng = secureRng }: NewGameOptions): GameState {
  const n = playerIds.length;
  if (n < RULES.MIN_PLAYERS || n > RULES.MAX_PLAYERS) throw new EngineError('INVALID_PLAYER_COUNT');
  if (new Set(playerIds).size !== n) throw new EngineError('DUPLICATE_PLAYER');

  let currentIndex: number;
  if (firstPlayerId === undefined) {
    currentIndex = Math.floor(rng() * n);
  } else {
    currentIndex = playerIds.indexOf(firstPlayerId);
    if (currentIndex === -1) throw new EngineError('UNKNOWN_PLAYER');
  }

  const deck = shuffle(createDeck(), rng);
  const players = playerIds.map((id) => ({ id, status: 'active' as const, hand: [] as Card[] }));
  for (let round = 0; round < RULES.HAND_SIZE; round++) {
    for (const p of players) p.hand.push(deck.pop()!);
  }

  return {
    status: 'playing',
    players,
    drawPile: deck,
    discardPile: [],
    total: 0,
    currentIndex,
    winnerId: null,
    turn: 1,
  };
}

/**
 * Nouveau total après une carte. Peut dépasser 49 (c'est l'appelant qui élimine).
 * Lève INVALID_JOKER_VALUE si un Joker n'a pas une valeur entière de 0 à 49.
 */
export function computeNewTotal(total: number, card: Card, jokerValue?: number): number {
  if (card.rank === 'JOKER') {
    if (
      typeof jokerValue !== 'number' ||
      !Number.isInteger(jokerValue) ||
      jokerValue < RULES.JOKER_MIN ||
      jokerValue > RULES.JOKER_MAX
    ) {
      throw new EngineError('INVALID_JOKER_VALUE');
    }
    return jokerValue;
  }
  if (card.rank === 9) return total;
  if (card.rank === 10) return Math.max(0, total - RULES.TEN_VALUE);
  return total + card.rank; // 1 à 8
}

function cloneState(s: GameState): GameState {
  return {
    ...s,
    players: s.players.map((p) => ({ ...p, hand: p.hand.slice() })),
    drawPile: s.drawPile.slice(),
    discardPile: s.discardPile.slice(),
  };
}

function nextActiveIndex(s: GameState, from: number): number {
  const n = s.players.length;
  for (let i = 1; i <= n; i++) {
    const idx = (from + i) % n;
    if (s.players[idx].status === 'active') return idx;
  }
  return from;
}

/** C7 : si la pioche est vide, la défausse est mélangée pour la reformer. */
function drawCard(s: GameState, playerIndex: number, rng: Rng, events: GameEvent[]): void {
  if (s.drawPile.length === 0) {
    if (s.discardPile.length === 0) return; // garde-fou : inatteignable avec 42 cartes et 8 joueurs au plus
    s.drawPile = shuffle(s.discardPile, rng);
    s.discardPile = [];
    events.push({ type: 'pile_reshuffled', size: s.drawPile.length });
  }
  s.players[playerIndex].hand.push(s.drawPile.pop()!);
}

/** Termine la partie s'il ne reste qu'un joueur actif. Retourne true si la partie est finie. */
function finishIfWinner(s: GameState, events: GameEvent[]): boolean {
  const active = s.players.filter((p) => p.status === 'active');
  if (active.length === 1) {
    s.status = 'finished';
    s.winnerId = active[0].id;
    events.push({ type: 'game_over', winnerId: active[0].id });
    return true;
  }
  return false;
}

function advanceTurn(s: GameState, events: GameEvent[]): void {
  s.currentIndex = nextActiveIndex(s, s.currentIndex);
  s.turn += 1;
  events.push({ type: 'turn_started', playerId: s.players[s.currentIndex].id, turn: s.turn });
}

/** Joue un coup. L'état d'entrée n'est jamais modifié. Toute erreur est levée avant la moindre modification. */
export function playCard(state: GameState, playerId: string, move: Move, rng: Rng = secureRng): PlayResult {
  if (state.status !== 'playing') throw new EngineError('GAME_NOT_PLAYING');
  const current = state.players[state.currentIndex];
  if (current.id !== playerId) throw new EngineError('NOT_YOUR_TURN');
  const card = current.hand.find((c) => c.id === move.cardId);
  if (!card) throw new EngineError('CARD_NOT_IN_HAND');
  const newTotal = computeNewTotal(state.total, card, move.jokerValue);

  const s = cloneState(state);
  const events: GameEvent[] = [];
  const player = s.players[s.currentIndex];

  player.hand = player.hand.filter((c) => c.id !== card.id);
  s.discardPile.push(card);
  events.push({
    type: 'card_played',
    playerId,
    card,
    ...(card.rank === 'JOKER' ? { jokerValue: move.jokerValue } : {}),
    from: state.total,
    to: newTotal,
  });

  if (newTotal > RULES.MAX_TOTAL) {
    // C6 : le terrain garde sa valeur d'avant le coup. Pas de pioche. La main va à la défausse.
    player.status = 'eliminated';
    s.discardPile.push(...player.hand);
    player.hand = [];
    events.push({ type: 'player_eliminated', playerId, reason: 'over49', attemptedTotal: newTotal });
  } else {
    s.total = newTotal;
    drawCard(s, s.currentIndex, rng, events);
  }

  if (!finishIfWinner(s, events)) advanceTurn(s, events);
  return { state: s, events };
}

/** Élimine un joueur absent : inactivité prolongée ('timeout'), déconnexion prolongée ou exclusion par l'hôte ('kicked'). */
export function forfeitPlayer(state: GameState, playerId: string, reason: 'timeout' | 'disconnect' | 'kicked'): PlayResult {
  if (state.status !== 'playing') throw new EngineError('GAME_NOT_PLAYING');
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx === -1) throw new EngineError('UNKNOWN_PLAYER');
  if (state.players[idx].status !== 'active') throw new EngineError('PLAYER_NOT_ACTIVE');

  const s = cloneState(state);
  const events: GameEvent[] = [];
  const player = s.players[idx];
  player.status = 'forfeit';
  s.discardPile.push(...player.hand);
  player.hand = [];
  events.push({ type: 'player_eliminated', playerId, reason });

  if (!finishIfWinner(s, events) && idx === s.currentIndex) advanceTurn(s, events);
  return { state: s, events };
}

/**
 * C9 : coup joué par le serveur quand le délai de 20 secondes est dépassé.
 * 1) une carte non-Joker qui garde le total à 49 ou moins, au hasard ;
 * 2) sinon un Joker avec le total courant comme valeur ;
 * 3) sinon une carte au hasard (élimination).
 */
export function autoMove(state: GameState, rng: Rng = secureRng): Move {
  const player = state.players[state.currentIndex];
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rng() * xs.length)];
  const safe = player.hand.filter(
    (c) => c.rank !== 'JOKER' && computeNewTotal(state.total, c) <= RULES.MAX_TOTAL,
  );
  if (safe.length > 0) return { cardId: pick(safe).id };
  const joker = player.hand.find((c) => c.rank === 'JOKER');
  if (joker) return { cardId: joker.id, jokerValue: state.total };
  return { cardId: pick(player.hand).id };
}
