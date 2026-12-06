export type Suit = 'S' | 'H' | 'D' | 'C'; // pique, cœur, carreau, trèfle (purement décoratif)
export type NumberRank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type Rank = NumberRank | 'JOKER';

export interface Card {
  id: string; // ex. "8S", "10D", "JK1"
  rank: Rank;
  suit: Suit | null; // null pour les Jokers
}

export type PlayerStatus = 'active' | 'eliminated' | 'forfeit';

export interface Player {
  id: string;
  hand: Card[];
  status: PlayerStatus;
}

export interface GameState {
  status: 'playing' | 'finished';
  /** Ordre du tableau = ordre des sièges. Le joueur suivant est l'index + 1 (sens anti-horaire). */
  players: Player[];
  /** Le dessus de la pioche est la fin du tableau. */
  drawPile: Card[];
  discardPile: Card[];
  /** Total du terrain, de 0 à 49. */
  total: number;
  currentIndex: number;
  winnerId: string | null;
  turn: number;
}

export interface Move {
  cardId: string;
  /** Obligatoire pour un Joker : entier de 0 à 49. */
  jokerValue?: number;
}

export type Rng = () => number;

export type GameEvent =
  | { type: 'card_played'; playerId: string; card: Card; jokerValue?: number; from: number; to: number }
  | { type: 'player_eliminated'; playerId: string; reason: 'over49' | 'timeout' | 'disconnect' | 'kicked'; attemptedTotal?: number }
  | { type: 'pile_reshuffled'; size: number }
  | { type: 'turn_started'; playerId: string; turn: number }
  | { type: 'game_over'; winnerId: string };

export interface PlayResult {
  state: GameState;
  events: GameEvent[];
}

export type EngineErrorCode =
  | 'INVALID_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER'
  | 'UNKNOWN_PLAYER'
  | 'PLAYER_NOT_ACTIVE'
  | 'GAME_NOT_PLAYING'
  | 'NOT_YOUR_TURN'
  | 'CARD_NOT_IN_HAND'
  | 'INVALID_JOKER_VALUE';
