import { randomBytes, randomInt } from 'node:crypto';
import { EngineError, RULES, autoMove, forfeitPlayer, newGame, playCard, secureRng } from '../engine.js';
import type { Card, GameState, Move, PlayResult, Rng } from '../types.js';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  DEFAULT_CONFIG,
  NAME_PATTERN,
  ServerError,
  type Config,
  type GameView,
  type Snapshot,
  type TableStatus,
  type TableView,
} from './protocole.js';

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => {
    const handle = setTimeout(fn, ms);
    handle.unref?.();
    return handle;
  },
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

/** Le gestionnaire ne connaît pas Socket.io : il envoie via cette interface. */
export interface Emitter {
  toPlayer(playerId: string, event: string, payload: unknown): void;
}

interface Session {
  playerId: string;
  token: string;
  name: string;
  connected: boolean;
  lastSeen: number;
  tableCode: string | null;
  graceTimer: unknown | null;
}

interface Member {
  playerId: string;
  /** Joueur parti en cours de partie : son siège reste dans la partie mais il n'est plus à la table. */
  left: boolean;
}

interface Table {
  code: string;
  hostId: string;
  maxPlayers: number;
  status: TableStatus;
  members: Member[];
  names: Map<string, string>;
  game: GameState | null;
  wins: Map<string, number>;
  lastWinnerId: string | null;
  lastPlayed: Card | null;
  deadline: number | null;
  turnTimer: unknown | null;
  turnToken: number;
  timeouts: Map<string, number>;
}

export interface ManagerOptions {
  emitter: Emitter;
  clock?: Clock;
  config?: Partial<Config>;
  rng?: Rng;
}

function parseMove(raw: unknown): Move {
  if (typeof raw !== 'object' || raw === null) throw new ServerError('INVALID_PAYLOAD');
  const { cardId, jokerValue } = raw as Record<string, unknown>;
  if (typeof cardId !== 'string' || cardId.length === 0 || cardId.length > 8) throw new ServerError('INVALID_PAYLOAD');
  if (jokerValue !== undefined && typeof jokerValue !== 'number') throw new ServerError('INVALID_PAYLOAD');
  return jokerValue === undefined ? { cardId } : { cardId, jokerValue };
}

/** Convertit une erreur du moteur en erreur serveur (même code). */
function guard<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof EngineError) throw new ServerError(e.code, e.message);
    throw e;
  }
}

export class TableManager {
  private readonly emitter: Emitter;
  private readonly clock: Clock;
  private readonly cfg: Config;
  private readonly rng: Rng;
  private readonly byId = new Map<string, Session>();
  private readonly byToken = new Map<string, Session>();
  private readonly tables = new Map<string, Table>();

  constructor(opts: ManagerOptions) {
    this.emitter = opts.emitter;
    this.clock = opts.clock ?? realClock;
    this.cfg = { ...DEFAULT_CONFIG, ...opts.config };
    this.rng = opts.rng ?? secureRng;
  }

  // ---------- sessions ----------

  /** Ouvre une session (nouveau pseudo) ou reprend une session existante (jeton). */
  openSession(input: { name?: unknown; token?: unknown }): { session: { playerId: string; token: string; name: string }; resumed: boolean } {
    if (input.token !== undefined && input.token !== null && input.token !== '') {
      const s = typeof input.token === 'string' ? this.byToken.get(input.token) : undefined;
      if (!s) throw new ServerError('INVALID_TOKEN');
      s.lastSeen = this.clock.now();
      return { session: { playerId: s.playerId, token: s.token, name: s.name }, resumed: true };
    }
    if (typeof input.name !== 'string') throw new ServerError('INVALID_NAME');
    const name = input.name.normalize('NFC').trim();
    if (!NAME_PATTERN.test(name)) throw new ServerError('INVALID_NAME', 'Le pseudo doit compter 2 à 16 lettres, chiffres, _ ou -.');
    const s: Session = {
      playerId: randomBytes(8).toString('hex'),
      token: randomBytes(24).toString('hex'),
      name,
      connected: false,
      lastSeen: this.clock.now(),
      tableCode: null,
      graceTimer: null,
    };
    this.byId.set(s.playerId, s);
    this.byToken.set(s.token, s);
    return { session: { playerId: s.playerId, token: s.token, name }, resumed: false };
  }

  /** Premier socket du joueur connecté (ou retour après déconnexion). */
  onReconnect(playerId: string): void {
    const s = this.session(playerId);
    s.connected = true;
    s.lastSeen = this.clock.now();
    this.clearGrace(s);
    const table = this.tableOf(s);
    if (!table) return;
    this.broadcastTable(table);
    if (table.game) this.broadcastState(table);
    // Le joueur est de retour : son tour repart sur un chronomètre complet.
    if (table.status === 'playing' && this.currentPlayerId(table) === playerId) this.armTurn(table);
  }

  /** Dernier socket du joueur fermé. Il a reconnectGraceMs pour revenir (C10). */
  onDisconnect(playerId: string): void {
    const s = this.byId.get(playerId);
    if (!s) return;
    s.connected = false;
    s.lastSeen = this.clock.now();
    const table = this.tableOf(s);
    if (!table) return;
    this.clearGrace(s);
    s.graceTimer = this.clock.setTimeout(() => this.onGraceExpired(playerId), this.cfg.reconnectGraceMs);
    this.broadcastTable(table);
    if (table.game) this.broadcastState(table);
    // Son tour sera joué automatiquement après un court délai.
    if (table.status === 'playing' && this.currentPlayerId(table) === playerId) this.armTurn(table);
  }

  snapshotFor(playerId: string): Snapshot {
    const table = this.tableOf(this.session(playerId));
    if (!table) return { table: null, game: null };
    return { table: this.tableView(table), game: this.gameView(table, playerId) };
  }

  /** Oublie les sessions déconnectées, sans table, inactives depuis sessionTtlMs. */
  sweep(): number {
    const now = this.clock.now();
    let removed = 0;
    for (const s of [...this.byId.values()]) {
      if (!s.connected && !s.tableCode && now - s.lastSeen > this.cfg.sessionTtlMs) {
        this.byId.delete(s.playerId);
        this.byToken.delete(s.token);
        removed++;
      }
    }
    return removed;
  }

  stats(): { tables: number; sessions: number } {
    return { tables: this.tables.size, sessions: this.byId.size };
  }

  /** Arrête tous les chronomètres (arrêt du serveur, fin de test). */
  closeAll(): void {
    for (const t of this.tables.values()) this.clearTurn(t);
    for (const s of this.byId.values()) this.clearGrace(s);
  }

  // ---------- tables ----------

  createTable(playerId: string, rawOptions: unknown): string {
    const s = this.session(playerId);
    if (s.tableCode) throw new ServerError('ALREADY_IN_TABLE');
    let maxPlayers: number = RULES.MAX_PLAYERS;
    if (typeof rawOptions === 'object' && rawOptions !== null && 'maxPlayers' in rawOptions) {
      const v = (rawOptions as { maxPlayers: unknown }).maxPlayers;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < RULES.MIN_PLAYERS || v > RULES.MAX_PLAYERS) {
        throw new ServerError('INVALID_MAX_PLAYERS');
      }
      maxPlayers = v;
    }
    const table: Table = {
      code: this.newCode(),
      hostId: playerId,
      maxPlayers,
      status: 'waiting',
      members: [{ playerId, left: false }],
      names: new Map([[playerId, s.name]]),
      game: null,
      wins: new Map(),
      lastWinnerId: null,
      lastPlayed: null,
      deadline: null,
      turnTimer: null,
      turnToken: 0,
      timeouts: new Map(),
    };
    this.tables.set(table.code, table);
    s.tableCode = table.code;
    this.broadcastTable(table);
    return table.code;
  }

  joinTable(playerId: string, rawCode: unknown): string {
    const s = this.session(playerId);
    if (typeof rawCode !== 'string') throw new ServerError('INVALID_PAYLOAD');
    const code = rawCode.trim().toUpperCase();
    const table = this.tables.get(code);
    if (!table) throw new ServerError('TABLE_NOT_FOUND');
    if (s.tableCode === code) return code; // déjà à cette table : sans effet
    if (s.tableCode) throw new ServerError('ALREADY_IN_TABLE');
    if (table.status === 'playing') throw new ServerError('GAME_IN_PROGRESS');
    const present = table.members.filter((m) => !m.left);
    if (present.length >= table.maxPlayers) throw new ServerError('TABLE_FULL');
    if (present.some((m) => table.names.get(m.playerId)!.toLowerCase() === s.name.toLowerCase())) {
      throw new ServerError('NAME_TAKEN');
    }
    table.members.push({ playerId, left: false });
    table.names.set(playerId, s.name);
    s.tableCode = code;
    this.broadcastTable(table);
    return code;
  }

  leaveTable(playerId: string): void {
    const s = this.session(playerId);
    const table = this.tableOf(s);
    if (!table) throw new ServerError('NOT_IN_TABLE');
    this.clearGrace(s);
    this.detach(table, s);
  }

  startGame(playerId: string): void {
    const table = this.requireTable(playerId);
    if (table.hostId !== playerId) throw new ServerError('NOT_HOST');
    if (table.status === 'playing') throw new ServerError('GAME_IN_PROGRESS');
    // Les joueurs déconnectés ne participent pas à la nouvelle partie.
    for (const m of [...table.members]) {
      if (!m.left && !this.session(m.playerId).connected) this.detach(table, this.session(m.playerId));
    }
    if (!this.tables.has(table.code)) throw new ServerError('NOT_ENOUGH_PLAYERS');
    const ids = table.members.filter((m) => !m.left).map((m) => m.playerId);
    if (ids.length < RULES.MIN_PLAYERS) throw new ServerError('NOT_ENOUGH_PLAYERS');

    // 1re partie : premier joueur tiré au sort. Ensuite : le vainqueur précédent commence.
    const firstPlayerId = table.lastWinnerId && ids.includes(table.lastWinnerId) ? table.lastWinnerId : undefined;
    table.game = newGame({ playerIds: ids, firstPlayerId, rng: this.rng });
    table.status = 'playing';
    table.timeouts.clear();
    table.lastPlayed = null;
    this.broadcastTable(table);
    // L'échéance du 1er tour doit figurer dans game_started : on programme le tour avant d'envoyer les vues.
    this.scheduleTurn(table);
    for (const id of ids) this.emitter.toPlayer(id, 'game_started', this.gameView(table, id));
    this.announceTurn(table);
  }

  play(playerId: string, rawMove: unknown): void {
    const table = this.requireTable(playerId);
    if (!table.game || table.status !== 'playing') throw new ServerError('GAME_NOT_PLAYING');
    const move = parseMove(rawMove);
    const result = guard(() => playCard(table.game!, playerId, move, this.rng));
    table.timeouts.set(playerId, 0); // un coup volontaire remet le compteur de délais à zéro
    this.apply(table, result);
  }

  // ---------- déroulement ----------

  private apply(table: Table, result: PlayResult): void {
    table.game = result.state;
    for (const ev of result.events) {
      if (ev.type === 'turn_started' || ev.type === 'game_over') continue;
      if (ev.type === 'card_played') table.lastPlayed = ev.card;
      this.toTable(table, ev.type, ev);
    }
    if (result.state.status === 'finished') {
      this.finish(table, result.state.winnerId!);
      return;
    }
    this.broadcastState(table);
    this.armTurn(table);
  }

  private finish(table: Table, winnerId: string): void {
    this.clearTurn(table);
    table.status = 'finished';
    table.deadline = null;
    table.lastWinnerId = winnerId;
    table.wins.set(winnerId, (table.wins.get(winnerId) ?? 0) + 1);
    // Les joueurs partis en cours de partie quittent la table.
    table.members = table.members.filter((m) => !m.left);
    this.toTable(table, 'game_over', { winnerId, wins: Object.fromEntries(table.wins) });
    this.broadcastState(table);
    this.afterMembershipChange(table);
  }

  private currentPlayerId(table: Table): string | null {
    const g = table.game;
    return g && g.status === 'playing' ? g.players[g.currentIndex].id : null;
  }

  /** Lance le chronomètre du joueur courant et annonce son tour. */
  private armTurn(table: Table): void {
    this.scheduleTurn(table);
    this.announceTurn(table);
  }

  /** Programme le chronomètre du joueur courant (échéance et délai d'expiration), sans rien envoyer. */
  private scheduleTurn(table: Table): void {
    this.clearTurn(table);
    const playerId = this.currentPlayerId(table);
    if (!playerId || !table.game) return;
    const s = this.session(playerId);
    const delay = s.connected ? this.cfg.turnMs : this.cfg.autoPlayDelayMs;
    const token = ++table.turnToken;
    table.deadline = this.clock.now() + delay;
    table.turnTimer = this.clock.setTimeout(() => this.onTurnExpired(table.code, token), delay);
  }

  private announceTurn(table: Table): void {
    const playerId = this.currentPlayerId(table);
    if (!playerId || !table.game || table.deadline === null) return;
    this.toTable(table, 'turn_started', { playerId, turn: table.game.turn, deadline: table.deadline });
  }

  private clearTurn(table: Table): void {
    if (table.turnTimer !== null) this.clock.clearTimeout(table.turnTimer);
    table.turnTimer = null;
  }

  private onTurnExpired(code: string, token: number): void {
    const table = this.tables.get(code);
    if (!table || table.turnToken !== token || !table.game || table.status !== 'playing') return;
    const g = table.game;
    const playerId = g.players[g.currentIndex].id;
    const s = this.session(playerId);
    let result: PlayResult;
    if (!s.connected) {
      // C10 : joueur déconnecté, son tour est joué automatiquement (sans compter comme un délai).
      result = playCard(g, playerId, autoMove(g, this.rng), this.rng);
    } else {
      // C9 : le 2e délai consécutif vaut forfait.
      const n = (table.timeouts.get(playerId) ?? 0) + 1;
      table.timeouts.set(playerId, n);
      result =
        n >= this.cfg.maxConsecutiveTimeouts
          ? forfeitPlayer(g, playerId, 'timeout')
          : playCard(g, playerId, autoMove(g, this.rng), this.rng);
    }
    this.apply(table, result);
  }

  private onGraceExpired(playerId: string): void {
    const s = this.byId.get(playerId);
    if (!s || s.connected) return;
    s.graceTimer = null;
    const table = this.tableOf(s);
    if (table) this.detach(table, s);
  }

  /** Retire un joueur de la table (départ volontaire ou fin du délai de reconnexion). */
  private detach(table: Table, s: Session): void {
    const member = table.members.find((m) => m.playerId === s.playerId);
    s.tableCode = null;
    if (!member) return;
    if (table.status === 'playing' && table.game) {
      member.left = true;
      const player = table.game.players.find((p) => p.id === s.playerId);
      const result = player?.status === 'active' ? forfeitPlayer(table.game, s.playerId, 'disconnect') : null;
      this.afterMembershipChange(table);
      if (result && this.tables.get(table.code) === table) this.apply(table, result);
    } else {
      table.members = table.members.filter((m) => m !== member);
      this.afterMembershipChange(table);
    }
  }

  private afterMembershipChange(table: Table): void {
    const present = table.members.filter((m) => !m.left);
    if (present.length === 0) {
      this.deleteTable(table);
      return;
    }
    if (!present.some((m) => m.playerId === table.hostId)) {
      table.hostId = (present.find((m) => this.session(m.playerId).connected) ?? present[0]).playerId;
    }
    this.broadcastTable(table);
  }

  private deleteTable(table: Table): void {
    this.clearTurn(table);
    this.tables.delete(table.code);
    for (const m of table.members) {
      const s = this.byId.get(m.playerId);
      if (s && s.tableCode === table.code) s.tableCode = null;
    }
  }

  // ---------- vues et envoi ----------

  private tableView(table: Table): TableView {
    return {
      code: table.code,
      hostId: table.hostId,
      maxPlayers: table.maxPlayers,
      status: table.status,
      members: table.members
        .filter((m) => !m.left)
        .map((m) => ({
          playerId: m.playerId,
          name: table.names.get(m.playerId)!,
          connected: this.session(m.playerId).connected,
          wins: table.wins.get(m.playerId) ?? 0,
          isHost: m.playerId === table.hostId,
        })),
    };
  }

  private gameView(table: Table, viewerId: string): GameView | null {
    const g = table.game;
    if (!g) return null;
    const me = g.players.find((p) => p.id === viewerId);
    return {
      status: g.status,
      total: g.total,
      turn: g.turn,
      currentPlayerId: g.status === 'playing' ? g.players[g.currentIndex].id : null,
      deadline: g.status === 'playing' ? table.deadline : null,
      serverTime: this.clock.now(),
      direction: 'anticlockwise',
      players: g.players.map((p) => ({
        playerId: p.id,
        name: table.names.get(p.id)!,
        status: p.status,
        handCount: p.hand.length,
        connected: this.byId.get(p.id)?.connected ?? false,
      })),
      hand: me ? me.hand : [],
      drawCount: g.drawPile.length,
      discardCount: g.discardPile.length,
      lastPlayed: table.lastPlayed,
      winnerId: g.winnerId,
    };
  }

  private toTable(table: Table, event: string, payload: unknown): void {
    for (const m of table.members) if (!m.left) this.emitter.toPlayer(m.playerId, event, payload);
  }

  private broadcastTable(table: Table): void {
    this.toTable(table, 'table_updated', this.tableView(table));
  }

  private broadcastState(table: Table): void {
    for (const m of table.members) {
      if (!m.left) this.emitter.toPlayer(m.playerId, 'game_state', this.gameView(table, m.playerId));
    }
  }

  // ---------- outils ----------

  private session(playerId: string): Session {
    const s = this.byId.get(playerId);
    if (!s) throw new ServerError('INVALID_TOKEN');
    return s;
  }

  private tableOf(s: Session): Table | null {
    return s.tableCode ? (this.tables.get(s.tableCode) ?? null) : null;
  }

  private requireTable(playerId: string): Table {
    const table = this.tableOf(this.session(playerId));
    if (!table) throw new ServerError('NOT_IN_TABLE');
    return table;
  }

  private clearGrace(s: Session): void {
    if (s.graceTimer !== null) this.clock.clearTimeout(s.graceTimer);
    s.graceTimer = null;
  }

  private newCode(): string {
    for (;;) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
      if (!this.tables.has(code)) return code;
    }
  }
}
