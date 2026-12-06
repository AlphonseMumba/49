import { io, type Socket } from 'socket.io-client';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { cardName } from './lib/cards';
import { errorText } from './lib/messages';
import type { Ack, BotLevel, Card, GameView, Snapshot, TableView } from './net/types';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function memoryStorage(): StorageLike {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

export type EliminationReason = 'over49' | 'timeout' | 'disconnect' | 'kicked';
export interface Elimination {
  playerId: string;
  turn: number;
  reason: EliminationReason;
  attempted?: number;
}
export interface FeedItem {
  id: number;
  text: string;
  tone: 'play' | 'bad' | 'info';
}
export interface Toast {
  id: number;
  text: string;
  tone: 'error' | 'info';
}
export interface GameOverInfo {
  winnerId: string;
  wins: Record<string, number>;
}
export interface IdleWarning {
  key: number;
  forfeitInMs: number;
}

export interface GameStoreState {
  connection: 'idle' | 'connecting' | 'connected' | 'reconnecting';
  session: { playerId: string; name: string; token: string } | null;
  table: TableView | null;
  game: GameView | null;
  names: Record<string, string>;
  toast: Toast | null;
  feed: FeedItem[];
  eliminations: Elimination[];
  crash: { key: number; playerId: string; attempted: number } | null;
  reshuffleKey: number;
  gameOver: GameOverInfo | null;
  /** Relance « Êtes-vous toujours là ? » reçue du serveur après une longue inactivité. */
  idleWarning: IdleWarning | null;
  pendingCode: string | null;

  connect(name: string): Promise<boolean>;
  resume(): Promise<boolean>;
  createTable(maxPlayers: number, bots?: { count: number; level: BotLevel }): Promise<boolean>;
  /** Partie solo : crée une table avec des bots et la lance aussitôt. */
  playSolo(botCount: number, level: BotLevel): Promise<boolean>;
  joinTable(code: string): Promise<boolean>;
  leaveTable(): Promise<void>;
  startGame(): Promise<boolean>;
  playCard(card: Card, jokerValue?: number): Promise<boolean>;
  addBot(level: BotLevel): Promise<boolean>;
  removeBot(playerId: string): Promise<boolean>;
  kickPlayer(playerId: string): Promise<boolean>;
  stillHere(): Promise<void>;
  setPendingCode(code: string | null): void;
  notify(text: string, tone?: 'error' | 'info'): void;
  dismissToast(): void;
  logout(): void;
}

export type GamePhase = 'login' | 'lobby' | 'waiting' | 'game';

export function selectPhase(s: Pick<GameStoreState, 'session' | 'table' | 'game'>): GamePhase {
  if (!s.session) return 'login';
  if (!s.table) return 'lobby';
  return s.game ? 'game' : 'waiting';
}

export interface GameStoreOptions {
  /** Adresse du serveur ; par défaut, la page courante (le front est servi par le serveur du jeu). */
  url?: string;
  storage?: StorageLike;
  ioFactory?: typeof io;
  transports?: ('websocket' | 'polling')[];
}

const TOKEN_KEY = 'jeu49-token';
const NAME_RE = /^[\p{L}\p{N}_-]{2,16}$/u;
/** Remise à zéro de tout ce qui dépend d'une table. */
const resetState = (): Partial<GameStoreState> => ({ table: null, game: null, feed: [], eliminations: [], gameOver: null, crash: null, idleWarning: null });

export function createGameStore(options: GameStoreOptions = {}): StoreApi<GameStoreState> {
  const storage = options.storage ?? memoryStorage();
  const factory = options.ioFactory ?? io;
  let socket: Socket | null = null;
  let credentials: { name?: string; token?: string } = {};
  let seq = 0;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let crashTimer: ReturnType<typeof setTimeout> | undefined;

  const store = createStore<GameStoreState>()((set, get) => {
    const toast = (text: string, tone: Toast['tone'] = 'error') => {
      const id = ++seq;
      set({ toast: { id, text, tone } });
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => get().toast?.id === id && set({ toast: null }), 4500);
      toastTimer.unref?.();
    };

    const pushFeed = (text: string, tone: FeedItem['tone']) =>
      set((s) => ({ feed: [{ id: ++seq, text, tone }, ...s.feed].slice(0, 12) }));

    const mergeNames = (game: GameView | null, table: TableView | null) => {
      const names = { ...get().names };
      game?.players.forEach((p) => (names[p.playerId] = p.name));
      table?.members.forEach((m) => (names[m.playerId] = m.name));
      return names;
    };
    const nameOf = (id: string) => get().names[id] ?? 'Un joueur';

    /** La relance disparaît dès que mon drapeau d'inactivité est levé côté serveur. */
    const idleAfter = (game: GameView | null): Partial<GameStoreState> => {
      const me = get().session?.playerId;
      return game?.players.find((p) => p.playerId === me)?.idle ? {} : { idleWarning: null };
    };

    const request = <T extends object = object>(event: string, payload?: unknown): Promise<Ack<T>> =>
      new Promise((resolve) => {
        if (!socket?.connected) return resolve({ ok: false, error: { code: 'INTERNAL', message: errorText('OFFLINE') } });
        socket.timeout(8000).emit(event, payload, (err: Error | null, res: Ack<T>) =>
          resolve(err ? { ok: false, error: { code: 'INTERNAL', message: errorText('TIMEOUT') } } : res),
        );
      });

    /** Envoie une action ; en cas d'erreur, affiche un message clair. */
    const act = async (event: string, payload?: unknown): Promise<boolean> => {
      const r = await request(event, payload);
      if (!r.ok) toast(errorText(r.error.code));
      return r.ok;
    };

    function openSocket(): Promise<boolean> {
      socket?.removeAllListeners();
      socket?.close();
      set({ connection: 'connecting' });
      const opts = {
        auth: (cb: (data: object) => void) => cb(credentials.token ? { token: credentials.token } : { name: credentials.name }),
        transports: options.transports,
      };
      const s = options.url ? factory(options.url, opts) : factory(opts);
      socket = s;

      return new Promise<boolean>((resolve) => {
        let settled = false;
        const settle = (ok: boolean) => {
          if (!settled) {
            settled = true;
            resolve(ok);
          }
        };

        s.on('session', (p: { playerId: string; token: string; name: string; snapshot: Snapshot }) => {
          credentials = { token: p.token };
          storage.setItem(TOKEN_KEY, p.token);
          set({
            connection: 'connected',
            session: { playerId: p.playerId, name: p.name, token: p.token },
            table: p.snapshot.table,
            game: p.snapshot.game,
            names: mergeNames(p.snapshot.game, p.snapshot.table),
          });
          settle(true);
        });

        s.on('connect_error', (err: Error) => {
          const code = err.message;
          if (code === 'INVALID_TOKEN' || code === 'INVALID_NAME') {
            storage.removeItem(TOKEN_KEY);
            credentials = {};
            s.removeAllListeners();
            s.close();
            set({ connection: 'idle', session: null, ...resetState() });
            toast(errorText(code));
            settle(false);
          } else if (!settled) {
            s.removeAllListeners();
            s.close();
            set({ connection: 'idle' });
            toast('Impossible de joindre le serveur. Vérifiez votre connexion.');
            settle(false);
          } else {
            set({ connection: 'reconnecting' });
          }
        });

        s.on('disconnect', (reason: string) => {
          if (reason !== 'io client disconnect') set({ connection: 'reconnecting' });
        });

        s.on('table_updated', (table: TableView) => set({ table, names: mergeNames(null, table) }));

        s.on('game_started', (game: GameView) =>
          set({ game, names: mergeNames(game, null), eliminations: [], feed: [], gameOver: null, crash: null, idleWarning: null }),
        );
        s.on('game_state', (game: GameView) => set({ game, names: mergeNames(game, null), ...idleAfter(game) }));

        s.on('card_played', (e: { playerId: string; card: Card; jokerValue?: number; from: number; to: number }) => {
          const who = nameOf(e.playerId);
          const text =
            e.card.rank === 'JOKER' ? `${who} pose un Joker et fixe le terrain à ${e.jokerValue}` : `${who} pose ${cardName(e.card)} : ${e.from} → ${e.to}`;
          pushFeed(text, e.to > 49 ? 'bad' : 'play');
        });

        s.on('player_eliminated', (e: { playerId: string; reason: EliminationReason; attemptedTotal?: number }) => {
          const turn = get().game?.turn ?? 0;
          set((st) => ({ eliminations: [...st.eliminations, { playerId: e.playerId, turn, reason: e.reason, attempted: e.attemptedTotal }] }));
          const who = nameOf(e.playerId);
          if (e.reason === 'over49') {
            pushFeed(`${who} dépasse 49 (${e.attemptedTotal}) : éliminé`, 'bad');
            const key = ++seq;
            set({ crash: { key, playerId: e.playerId, attempted: e.attemptedTotal ?? 50 } });
            clearTimeout(crashTimer);
            crashTimer = setTimeout(() => get().crash?.key === key && set({ crash: null }), 2200);
            crashTimer.unref?.();
          } else {
            const why = { timeout: 'absent trop longtemps', disconnect: 'déconnecté', kicked: 'exclu par l\'hôte' }[e.reason];
            pushFeed(`${who} est éliminé : ${why}`, 'bad');
          }
        });

        s.on('pile_reshuffled', () => {
          set((st) => ({ reshuffleKey: st.reshuffleKey + 1 }));
          pushFeed('La défausse a été remélangée en pioche', 'info');
        });

        s.on('game_over', (g: GameOverInfo) => {
          set({ gameOver: g, idleWarning: null });
          pushFeed(`${nameOf(g.winnerId)} remporte la partie`, 'info');
        });

        s.on('idle_warning', (e: { forfeitInMs: number }) => set({ idleWarning: { key: ++seq, forfeitInMs: e.forfeitInMs } }));

        s.on('kicked', () => {
          set({ ...resetState() });
          toast("Vous avez été exclu de la table par l'hôte.");
        });
      });
    }

    return {
      connection: 'idle',
      session: null,
      table: null,
      game: null,
      names: {},
      toast: null,
      feed: [],
      eliminations: [],
      crash: null,
      reshuffleKey: 0,
      gameOver: null,
      idleWarning: null,
      pendingCode: null,

      async connect(name) {
        const clean = name.normalize('NFC').trim();
        if (!NAME_RE.test(clean)) {
          toast(errorText('INVALID_NAME'));
          return false;
        }
        credentials = { name: clean };
        return openSocket();
      },

      async resume() {
        const token = storage.getItem(TOKEN_KEY);
        if (!token) return false;
        credentials = { token };
        return openSocket();
      },

      async createTable(maxPlayers, bots) {
        return act('create_table', bots ? { maxPlayers, bots } : { maxPlayers });
      },

      async playSolo(botCount, level) {
        if (!(await get().createTable(botCount + 1, { count: botCount, level }))) return false;
        return get().startGame();
      },

      async joinTable(code) {
        return act('join_table', { code: code.trim().toUpperCase() });
      },

      async leaveTable() {
        if (await act('leave_table')) set({ ...resetState() });
      },

      async startGame() {
        return act('start_game');
      },

      async playCard(card, jokerValue) {
        return act('play_card', { cardId: card.id, jokerValue });
      },

      async addBot(level) {
        return act('add_bot', { level });
      },

      async removeBot(playerId) {
        return act('remove_bot', { playerId });
      },

      async kickPlayer(playerId) {
        return act('kick_player', { playerId });
      },

      async stillHere() {
        set({ idleWarning: null });
        await act('still_here');
      },

      setPendingCode(code) {
        set({ pendingCode: code });
      },

      notify(text, tone = 'info') {
        toast(text, tone);
      },

      dismissToast() {
        set({ toast: null });
      },

      logout() {
        storage.removeItem(TOKEN_KEY);
        credentials = {};
        socket?.removeAllListeners();
        socket?.close();
        socket = null;
        set({ connection: 'idle', session: null, ...resetState() });
      },
    };
  });

  return store;
}
