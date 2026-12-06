import type { Card, EngineErrorCode, PlayerStatus } from '../types.js';

/** Réglages du serveur. Tous surchargeables pour les tests. */
export const DEFAULT_CONFIG = {
  /** Délai pour revenir après une déconnexion (C10). */
  reconnectGraceMs: 60_000,
  /** Un joueur déconnecté voit son tour joué automatiquement après ce court délai (C10). */
  autoPlayDelayMs: 1_500,
  /** Filet de sécurité : pas de décompte de tour, mais après ce délai sans jouer, le joueur reçoit « Êtes-vous toujours là ? ». */
  idleNudgeMs: 180_000,
  /** Sans réponse à ce délai (depuis le début du tour), le joueur est éliminé. */
  idleForfeitMs: 300_000,
  /** Un bot réfléchit entre ces deux durées (rythme humain). */
  botDelayMinMs: 900,
  botDelayMaxMs: 2_200,
  /** Quand plus aucun humain n'est en lice, les bots finissent la partie vite. */
  botFastDelayMs: 250,
  /** Une session sans table et déconnectée est oubliée après ce délai. */
  sessionTtlMs: 30 * 60_000,
} as const;

export type Config = { -readonly [K in keyof typeof DEFAULT_CONFIG]: number };

export const CODE_LENGTH = 6;
/** Sans 0, O, 1, I, L pour éviter les confusions à la saisie. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const NAME_PATTERN = /^[\p{L}\p{N}_-]{2,16}$/u;

export type BotLevel = 'easy' | 'normal' | 'hard';
export const BOT_LEVELS: readonly BotLevel[] = ['easy', 'normal', 'hard'];
export const BOT_NAMES = [
  'Zola', 'Ndombe', 'Baron_K', 'Mama_Lumière', 'Tonton_B', 'Amina', 'Scribe_Royal',
  'Maître_Ébène', 'Sphinx', 'Corbeau', 'Reine_Rouge', 'Dame_Pique', 'Roi_Cœur', 'Joker_Noir',
] as const;

export type ServerErrorCode =
  | EngineErrorCode
  | 'INVALID_NAME'
  | 'INVALID_TOKEN'
  | 'INVALID_PAYLOAD'
  | 'INVALID_MAX_PLAYERS'
  | 'INVALID_BOT_LEVEL'
  | 'INVALID_BOT_COUNT'
  | 'NOT_A_BOT'
  | 'CANNOT_KICK_SELF'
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
  members: {
    playerId: string;
    name: string;
    connected: boolean;
    wins: number;
    isHost: boolean;
    isBot: boolean;
    botLevel: BotLevel | null;
  }[];
}

/** Vue d'une partie pour UN joueur : sa main uniquement, jamais la pioche ni les mains adverses. */
export interface GameView {
  status: 'playing' | 'finished';
  total: number;
  turn: number;
  currentPlayerId: string | null;
  direction: 'anticlockwise';
  players: {
    playerId: string;
    name: string;
    status: PlayerStatus;
    handCount: number;
    connected: boolean;
    isBot: boolean;
    /** Le joueur dont c'est le tour n'a pas joué depuis longtemps : il a reçu une relance. */
    idle: boolean;
  }[];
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
