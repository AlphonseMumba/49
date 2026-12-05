import type { Card, EngineErrorCode, PlayerStatus } from '../types.js';

/** Réglages du serveur (section 7 du rapport). Tous surchargeables pour les tests. */
export const DEFAULT_CONFIG = {
  /** Durée d'un tour : 20 secondes, fixe (décision validée). */
  turnMs: 20_000,
  /** Délai pour revenir après une déconnexion (C10). */
  reconnectGraceMs: 60_000,
  /** Le 2e délai consécutif vaut forfait (C9). */
  maxConsecutiveTimeouts: 2,
  /** Un joueur déconnecté voit ses tours joués automatiquement après ce court délai (C10). */
  autoPlayDelayMs: 1_500,
  /** Une session sans table et déconnectée est oubliée après ce délai. */
  sessionTtlMs: 30 * 60_000,
} as const;

export type Config = { -readonly [K in keyof typeof DEFAULT_CONFIG]: number };

export const CODE_LENGTH = 6;
/** Sans 0, O, 1, I, L pour éviter les confusions à la saisie. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const NAME_PATTERN = /^[\p{L}\p{N}_-]{2,16}$/u;

export type ServerErrorCode =
  | EngineErrorCode
  | 'INVALID_NAME'
  | 'INVALID_TOKEN'
  | 'INVALID_PAYLOAD'
  | 'INVALID_MAX_PLAYERS'
  | 'NAME_TAKEN'
  | 'NOT_IN_TABLE'
  | 'ALREADY_IN_TABLE'
  | 'TABLE_NOT_FOUND'
  | 'TABLE_FULL'
  | 'GAME_IN_PROGRESS'
  | 'NOT_HOST'
  | 'NOT_ENOUGH_PLAYERS'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export class ServerError extends Error {
  constructor(public readonly code: ServerErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'ServerError';
  }
}

export type TableStatus = 'waiting' | 'playing' | 'finished';

export interface TableView {
  code: string;
  hostId: string;
  maxPlayers: number;
  status: TableStatus;
  members: { playerId: string; name: string; connected: boolean; wins: number; isHost: boolean }[];
}

/** Vue d'une partie pour UN joueur : sa main uniquement, jamais la pioche ni les mains adverses. */
export interface GameView {
  status: 'playing' | 'finished';
  total: number;
  turn: number;
  currentPlayerId: string | null;
  /** Échéance du tour en cours (timestamp ms, horloge du serveur), null hors partie. */
  deadline: number | null;
  /** Heure du serveur à l'envoi : le client calcule son décalage d'horloge pour le compte à rebours. */
  serverTime: number;
  direction: 'anticlockwise';
  players: { playerId: string; name: string; status: PlayerStatus; handCount: number; connected: boolean }[];
  hand: Card[];
  drawCount: number;
  discardCount: number;
  /** Dernière carte posée sur le terrain (pas la main d'un joueur éliminé). */
  lastPlayed: Card | null;
  winnerId: string | null;
}

export interface Snapshot {
  table: TableView | null;
  game: GameView | null;
}

/** Réponse d'un accusé de réception Socket.io. */
export type Ack<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: { code: ServerErrorCode; message: string } };
