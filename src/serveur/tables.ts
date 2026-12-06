import { randomBytes, randomInt } from 'node:crypto';
import { chooseBotMove, type BotView } from '../bots.js';
import { EngineError, RULES, autoMove, forfeitPlayer, newGame, playCard, secureRng } from '../engine.js';
import type { Card, GameState, Move, PlayResult, Rng } from '../types.js';
import {
  BOT_LEVELS,
  BOT_NAMES,
  CODE_ALPHABET,
  CODE_LENGTH,
  DEFAULT_CONFIG,
  NAME_PATTERN,
  ServerError,
  type BotLevel,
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
  /** Niveau du bot, null pour un humain. */
  bot: BotLevel | null;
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
  /** Joueur ayant reçu une relance d'inactivité. */
  idleId: string | null;
  turnTimer: unknown | null;
  turnToken: number;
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

function parseBotLevel(raw: unknown): BotLevel {
  if (raw === undefined) return 'normal';
  if (typeof raw === 'string' && (BOT_LEVELS as readonly string[]).includes(raw)) return raw as BotLevel;
  throw new ServerError('INVALID_BOT_LEVEL');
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
    // Le joueur est de retour : le filet d'inactivité repart de zéro.
    if (table.status === 'playing' && this.currentPlayerId(table) === playerId) this.scheduleTurn(table);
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
    if (table.status === 'playing' && this.currentPlayerId(table) === playerId) this.scheduleTurn(table);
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
    const opts = (typeof rawOptions === 'object' && rawOptions !== null ? rawOptions : {}) as Record<string, unknown>;

    let maxPlayers: number = RULES.MAX_PLAYERS;
    if ('maxPlayers' in opts) {
      const v = opts.maxPlayers;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < RULES.MIN_PLAYERS || v > RULES.MAX_PLAYERS) {
        throw new ServerError('INVALID_MAX_PLAYERS');
      }
      maxPlayers = v;
    }

    let botCount = 0;
    let botLevel: BotLevel = 'normal';
    if (opts.bots !== undefined) {
      const b = (typeof opts.bots === 'object' && opts.bots !== null ? opts.bots : {}) as Record<string, unknown>;
      const count = b.count;
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > RULES.MAX_PLAYERS - 1 || count > maxPlayers - 1) {
        throw new ServerError('INVALID_BOT_COUNT');
      }
      botCount = count;
      botLevel = parseBotLevel(b.level);
    }

    const table: Table = {
      code: this.newCode(),
      hostId: playerId,
      maxPlayers,
      status: 'waiting',
      members: [{ playerId, left: false, bot: null }],
      names: new Map([[playerId, s.name]]),
      game: null,
      wins: new Map(),
      lastWinnerId: null,
      lastPlayed: null,
      idleId: null,
      turnTimer: null,
      turnToken: 0,
    };
    this.tables.set(table.code, table);
    s.tableCode = table.code;
    for (let i = 0; i < botCount; i++) this.pushBot(table, botLevel);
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
    table.members.push({ playerId, left: false, bot: null });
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
    this.detach(table, s, 'disconnect');
  }

  /** L'hôte ajoute un bot (salle d'attente ou entre deux parties). */
  addBot(playerId: string, rawOptions: unknown): void {
    const table = this.hostTable(playerId);
    const level = parseBotLevel(typeof rawOptions === 'object' && rawOptions !== null ? (rawOptions as { level?: unknown }).level : undefined);
    if (table.members.filter((m) => !m.left).length >= table.maxPlayers) throw new ServerError('TABLE_FULL');
    this.pushBot(table, level);
    this.broadcastTable(table);
  }

  removeBot(playerId: string, rawBotId: unknown): void {
    const table = this.hostTable(playerId);
    const member = typeof rawBotId === 'string' ? table.members.find((m) => m.playerId === rawBotId && !m.left) : undefined;
    if (!member || !member.bot) throw new ServerError('NOT_A_BOT');
    table.members = table.members.filter((m) => m !== member);
    this.broadcastTable(table);
  }

  /** L'hôte exclut un joueur humain, par exemple un joueur absent qui bloque la table. */
  kickPlayer(playerId: string, rawTargetId: unknown): void {
    const table = this.requireTable(playerId);
    if (table.hostId !== playerId) throw new ServerError('NOT_HOST');
    if (rawTargetId === playerId) throw new ServerError('CANNOT_KICK_SELF');
    const member = typeof rawTargetId === 'string' ? table.members.find((m) => m.playerId === rawTargetId && !m.left && !m.bot) : undefined;
    if (!member) throw new ServerError('UNKNOWN_PLAYER');
    const target = this.session(member.playerId);
    this.emitter.toPlayer(target.playerId, 'kicked', { code: table.code });
    this.clearGrace(target);
    this.detach(table, target, 'kicked');
  }

  /** Le joueur répond à la relance d'inactivité : le filet repart de zéro. */
  stillHere(playerId: string): void {
    const table = this.requireTable(playerId);
    if (table.status === 'playing' && this.currentPlayerId(table) === playerId) {
      this.scheduleTurn(table);
      this.broadcastState(table);
    }
  }

  startGame(playerId: string): void {
    const table = this.requireTable(playerId);
    if (table.hostId !== playerId) throw new ServerError('NOT_HOST');
    if (table.status === 'playing') throw new ServerError('GAME_IN_PROGRESS');
    // Les joueurs humains déconnectés ne participent pas à la nouvelle partie.
    for (const m of [...table.members]) {
      if (!m.left && !m.bot && !this.session(m.playerId).connected) this.detach(table, this.session(m.playerId), 'disconnect');
    }
    if (!this.tables.has(table.code)) throw new ServerError('NOT_ENOUGH_PLAYERS');
    const ids = table.members.filter((m) => !m.left).map((m) => m.playerId);
    if (ids.length < RULES.MIN_PLAYERS) throw new ServerError('NOT_ENOUGH_PLAYERS');

    // 1re partie : premier joueur tiré au sort. Ensuite : le vainqueur précédent commence.
    const firstPlayerId = table.lastWinnerId && ids.includes(table.lastWinnerId) ? table.lastWinnerId : undefined;
    table.game = newGame({ playerIds: ids, firstPlayerId, rng: this.rng });
    table.status = 'playing';
    table.lastPlayed = null;
    table.idleId = null;
    this.broadcastTable(table);
    for (const id of ids) {
      if (!this.isBot(table, id)) this.emitter.toPlayer(id, 'game_started', this.gameView(table, id));
    }
    this.armTurn(table);
  }

  play(playerId: string, rawMove: unknown): void {
    const table = this.requireTable(playerId);
    if (!table.game || table.status !== 'playing') throw new ServerError('GAME_NOT_PLAYING');
    const move = parseMove(rawMove);
    const result = guard(() => playCard(table.game!, playerId, move, this.rng));
    this.apply(table, result);
  }

  // ---------- déroulement ----------

  private apply(table: Table, result: PlayResult): void {
    table.game = result.state;
    table.idleId = null;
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
    table.idleId = null;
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

  private armTurn(table: Table): void {
    this.scheduleTurn(table);
    const playerId = this.currentPlayerId(table);
    if (playerId && table.game) this.toTable(table, 'turn_started', { playerId, turn: table.game.turn });
  }

  /**
   * Programme ce qui doit se passer si le joueur courant ne joue pas :
   * - bot : il joue après un délai « humain » ;
   * - humain déconnecté : son tour est joué automatiquement après un court délai ;
   * - humain connecté : aucun décompte, seulement le filet d'inactivité (relance, puis élimination).
   */
  private scheduleTurn(table: Table): void {
    this.clearTurn(table);
    table.idleId = null;
    const playerId = this.currentPlayerId(table);
    if (!playerId || !table.game) return;
    const token = ++table.turnToken;
    const at = (delay: number, fn: () => void) => {
      table.turnTimer = this.clock.setTimeout(fn, delay);
    };

    if (this.isBot(table, playerId)) {
      const hasActiveHuman = table.game.players.some((p) => p.status === 'active' && !this.isBot(table, p.id));
      const { botDelayMinMs: lo, botDelayMaxMs: hi, botFastDelayMs } = this.cfg;
      const delay = hasActiveHuman ? lo + this.rng() * (hi - lo) : botFastDelayMs;
      at(delay, () => this.onBotTurn(table.code, token));
    } else if (!this.session(playerId).connected) {
      at(this.cfg.autoPlayDelayMs, () => this.onAutoPlay(table.code, token));
    } else {
      at(this.cfg.idleNudgeMs, () => this.onIdleNudge(table.code, token));
    }
  }

  private clearTurn(table: Table): void {
    if (table.turnTimer !== null) this.clock.clearTimeout(table.turnTimer);
    table.turnTimer = null;
  }

  /** Renvoie la table et le joueur courant si le minuteur est encore valable. */
  private live(code: string, token: number): { table: Table; g: GameState; playerId: string } | null {
    const table = this.tables.get(code);
    if (!table || table.turnToken !== token || !table.game || table.status !== 'playing') return null;
    const g = table.game;
    return { table, g, playerId: g.players[g.currentIndex].id };
  }

  private onBotTurn(code: string, token: number): void {
    const ctx = this.live(code, token);
    if (!ctx) return;
    const { table, g, playerId } = ctx;
    const level = table.members.find((m) => m.playerId === playerId)?.bot ?? 'normal';
    const me = g.players[g.currentIndex];
    const view: BotView = { total: g.total, hand: me.hand, opponents: g.players.filter((p) => p.status === 'active').length - 1 };
    let result: PlayResult;
    try {
      result = playCard(g, playerId, chooseBotMove(view, level, this.rng), this.rng);
    } catch (e) {
      console.error('[bot] coup invalide, repli sur un coup sûr', e);
      result = playCard(g, playerId, autoMove(g, this.rng), this.rng);
    }
    this.apply(table, result);
  }

  /** Humain déconnecté (C10) : son tour est joué automatiquement. */
  private onAutoPlay(code: string, token: number): void {
    const ctx = this.live(code, token);
    if (!ctx) return;
    this.apply(ctx.table, playCard(ctx.g, ctx.playerId, autoMove(ctx.g, this.rng), this.rng));
  }

  /** Filet de sécurité, étape 1 : « Êtes-vous toujours là ? » */
  private onIdleNudge(code: string, token: number): void {
    const ctx = this.live(code, token);
    if (!ctx) return;
    const { table, playerId } = ctx;
    const remaining = Math.max(0, this.cfg.idleForfeitMs - this.cfg.idleNudgeMs);
    table.idleId = playerId;
    this.emitter.toPlayer(playerId, 'idle_warning', { forfeitInMs: remaining });
    this.broadcastState(table);
    table.turnTimer = this.clock.setTimeout(() => this.onIdleForfeit(code, token), remaining);
  }

  /** Filet de sécurité, étape 2 : sans réponse, le joueur est éliminé pour ne pas bloquer la table. */
  private onIdleForfeit(code: string, token: number): void {
    const ctx = this.live(code, token);
    if (!ctx) return;
    this.apply(ctx.table, forfeitPlayer(ctx.g, ctx.playerId, 'timeout'));
  }

  private onGraceExpired(playerId: string): void {
    const s = this.byId.get(playerId);
    if (!s || s.connected) return;
    s.graceTimer = null;
    const table = this.tableOf(s);
    if (table) this.detach(table, s, 'disconnect');
  }

  /** Retire un joueur humain de la table (départ, exclusion ou fin du délai de reconnexion). */
  private detach(table: Table, s: Session, reason: 'disconnect' | 'kicked'): void {
    const member = table.members.find((m) => m.playerId === s.playerId);
    s.tableCode = null;
    if (!member) return;
    if (table.status === 'playing' && table.game) {
      member.left = true;
      const player = table.game.players.find((p) => p.id === s.playerId);
      const result = player?.status === 'active' ? forfeitPlayer(table.game, s.playerId, reason) : null;
      this.afterMembershipChange(table);
      if (result && this.tables.get(table.code) === table) this.apply(table, result);
    } else {
      table.members = table.members.filter((m) => m !== member);
      this.afterMembershipChange(table);
    }
  }

  private afterMembershipChange(table: Table): void {
    const humans = table.members.filter((m) => !m.left && !m.bot);
    if (humans.length === 0) {
      this.deleteTable(table); // une table sans humain ne fait plus tourner de bots
      return;
    }
    if (!humans.some((m) => m.playerId === table.hostId)) {
      table.hostId = (humans.find((m) => this.session(m.playerId).connected) ?? humans[0]).playerId;
    }
    this.broadcastTable(table);
  }

  private deleteTable(table: Table): void {
    this.clearTurn(table);
    table.turnToken++;
    this.tables.delete(table.code);
    for (const m of table.members) {
      const s = this.byId.get(m.playerId);
      if (s && s.tableCode === table.code) s.tableCode = null;
    }
  }

  // ---------- bots ----------

  private isBot(table: Table, playerId: string): boolean {
    return table.members.some((m) => m.playerId === playerId && m.bot !== null);
  }

  private connectedOf(table: Table, playerId: string): boolean {
    return this.isBot(table, playerId) ? true : (this.byId.get(playerId)?.connected ?? false);
  }

  private pushBot(table: Table, level: BotLevel): void {
    const taken = new Set([...table.names.values()].map((n) => n.toLowerCase()));
    const free = BOT_NAMES.filter((n) => !taken.has(n.toLowerCase()));
    const name = free.length > 0 ? free[Math.floor(this.rng() * free.length)] : `Bot_${table.members.length}`;
    const playerId = `bot-${randomBytes(4).toString('hex')}`;
    table.members.push({ playerId, left: false, bot: level });
    table.names.set(playerId, name);
  }

  /** Actions réservées à l'hôte, hors partie en cours. */
  private hostTable(playerId: string): Table {
    const table = this.requireTable(playerId);
    if (table.hostId !== playerId) throw new ServerError('NOT_HOST');
    if (table.status === 'playing') throw new ServerError('GAME_IN_PROGRESS');
    return table;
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
          connected: this.connectedOf(table, m.playerId),
          wins: table.wins.get(m.playerId) ?? 0,
          isHost: m.playerId === table.hostId,
          isBot: m.bot !== null,
          botLevel: m.bot,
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
      direction: 'anticlockwise',
      players: g.players.map((p) => ({
        playerId: p.id,
        name: table.names.get(p.id)!,
        status: p.status,
        handCount: p.hand.length,
        connected: this.connectedOf(table, p.id),
        isBot: this.isBot(table, p.id),
        idle: table.idleId === p.id,
      })),
      hand: me ? me.hand : [],
      drawCount: g.drawPile.length,
      discardCount: g.discardPile.length,
      lastPlayed: table.lastPlayed,
      winnerId: g.winnerId,
    };
  }

  private toTable(table: Table, event: string, payload: unknown): void {
    for (const m of table.members) if (!m.left && !m.bot) this.emitter.toPlayer(m.playerId, event, payload);
  }

  private broadcastTable(table: Table): void {
    this.toTable(table, 'table_updated', this.tableView(table));
  }

  private broadcastState(table: Table): void {
    for (const m of table.members) {
      if (!m.left && !m.bot) this.emitter.toPlayer(m.playerId, 'game_state', this.gameView(table, m.playerId));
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
