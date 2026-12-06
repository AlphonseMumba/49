import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import type { Rng } from '../types.js';
import { ServerError, type Ack, type Config } from './protocole.js';
import { TableManager, type Clock } from './tables.js';

export interface ServerOptions {
  config?: Partial<Config>;
  /** Origines autorisées pour les navigateurs d'un autre domaine (ex. le front sur Vercel). */
  corsOrigin?: string | string[];
  rng?: Rng;
  clock?: Clock;
  /** Dossier du front compilé. Par défaut client/dist ; `false` pour ne rien servir. */
  clientDir?: string | false;
}

const NO_CLIENT_PAGE = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jeu 49 : serveur prêt, front à compiler</title>
<style>body{font:16px/1.5 system-ui,sans-serif;background:#131317;color:#e4e1e7;max-width:34rem;margin:3rem auto;padding:0 1.2rem}
h1{color:#f2ca50;font-family:Georgia,serif}code,pre{background:#1f1f23;border:1px solid #4d4635;border-radius:6px;padding:.15rem .4rem}
pre{padding:.7rem 1rem;overflow-x:auto}a{color:#f2ca50}</style></head><body>
<h1>Le serveur du Jeu 49 fonctionne</h1>
<p>Mais l'interface n'est pas encore compilée, donc il n'y a rien à afficher ici. Dans un terminal, à la racine du projet :</p>
<pre>npm run install:client
npm run build:client</pre>
<p>Puis recharge cette page (inutile de redémarrer le serveur). Raccourci : <code>npm run start:prod</code> fait tout en une commande.</p>
<p>En attendant, la <a href="/debug">page de test</a> permet déjà de jouer, et <a href="/health">/health</a> montre l'état du serveur.</p>
</body></html>`;

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, '../../public');
const defaultClientDir = path.resolve(here, '../../client/dist');

function makeLimiter(max = 30, windowMs = 10_000): () => boolean {
  let stamps: number[] = [];
  return () => {
    const now = Date.now();
    stamps = stamps.filter((t) => now - t < windowMs);
    if (stamps.length >= max) return false;
    stamps.push(now);
    return true;
  };
}

export function createGameServer(options: ServerOptions = {}) {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: options.corsOrigin ?? false },
    // Sécurité : les messages du jeu sont minuscules.
    maxHttpBufferSize: 10_000,
  });

  const manager = new TableManager({
    emitter: { toPlayer: (playerId, event, payload) => void io.to(`player:${playerId}`).emit(event, payload) },
    config: options.config,
    rng: options.rng,
    clock: options.clock,
  });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', ...manager.stats() });
  });
  app.get('/debug', (_req, res) => {
    res.sendFile(path.join(publicDir, 'debug.html'));
  });

  // Front compilé (npm run build:client) : servi à la racine, avec repli sur index.html.
  const clientDir = options.clientDir === undefined ? defaultClientDir : options.clientDir;
  const hasClient = !!clientDir && existsSync(path.join(clientDir, 'index.html'));
  if (hasClient) {
    app.use(express.static(clientDir as string));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/socket.io')) return next();
      res.sendFile(path.join(clientDir as string, 'index.html'));
    });
  } else {
    // Front non compilé : une page d'aide plutôt qu'un « Cannot GET / ».
    app.get('/', (_req, res) => {
      res.type('html').send(NO_CLIENT_PAGE);
    });
  }

  // Authentification : un pseudo (nouvelle session) ou un jeton (reconnexion).
  io.use((socket, next) => {
    try {
      const auth = (socket.handshake.auth ?? {}) as { name?: unknown; token?: unknown };
      const { session, resumed } = manager.openSession(auth);
      socket.data.playerId = session.playerId;
      socket.data.session = session;
      socket.data.resumed = resumed;
      next();
    } catch (e) {
      const code = e instanceof ServerError ? e.code : 'INTERNAL';
      next(Object.assign(new Error(code), { data: { code } }));
    }
  });

  const socketCount = new Map<string, number>();

  io.on('connection', (socket: Socket) => {
    const playerId = socket.data.playerId as string;
    const allowed = makeLimiter();
    void socket.join(`player:${playerId}`);

    const count = (socketCount.get(playerId) ?? 0) + 1;
    socketCount.set(playerId, count);
    if (count === 1) manager.onReconnect(playerId);
    socket.emit('session', { ...socket.data.session, resumed: socket.data.resumed, snapshot: manager.snapshotFor(playerId) });

    function on(event: string, fn: (payload: unknown) => object | void): void {
      socket.on(event, (payload: unknown, ack?: unknown) => {
        // Le client peut appeler emit(event, callback) sans données.
        if (typeof payload === 'function') {
          ack = payload;
          payload = undefined;
        }
        const reply = (r: Ack) => {
          if (typeof ack === 'function') (ack as (r: Ack) => void)(r);
          else if (!r.ok) socket.emit('error_event', r.error);
        };
        try {
          if (!allowed()) throw new ServerError('RATE_LIMITED');
          reply({ ok: true, ...(fn(payload) ?? {}) });
        } catch (e) {
          if (e instanceof ServerError) reply({ ok: false, error: { code: e.code, message: e.message } });
          else {
            console.error(`[${event}]`, e);
            reply({ ok: false, error: { code: 'INTERNAL', message: 'Erreur interne' } });
          }
        }
      });
    }

    on('create_table', (p) => ({ code: manager.createTable(playerId, p) }));
    on('join_table', (p) => ({
      code: manager.joinTable(playerId, typeof p === 'object' && p !== null ? (p as { code?: unknown }).code : p),
    }));
    on('leave_table', () => {
      manager.leaveTable(playerId);
    });
    on('start_game', () => {
      manager.startGame(playerId);
    });
    on('play_card', (p) => {
      manager.play(playerId, p);
    });
    on('add_bot', (p) => {
      manager.addBot(playerId, p);
    });
    on('remove_bot', (p) => {
      manager.removeBot(playerId, typeof p === 'object' && p !== null ? (p as { playerId?: unknown }).playerId : p);
    });
    on('kick_player', (p) => {
      manager.kickPlayer(playerId, typeof p === 'object' && p !== null ? (p as { playerId?: unknown }).playerId : p);
    });
    on('still_here', () => {
      manager.stillHere(playerId);
    });
    on('get_state', () => ({ snapshot: manager.snapshotFor(playerId) }));

    socket.on('disconnect', () => {
      const left = (socketCount.get(playerId) ?? 1) - 1;
      if (left <= 0) {
        socketCount.delete(playerId);
        manager.onDisconnect(playerId);
      } else {
        socketCount.set(playerId, left);
      }
    });
  });

  const sweeper = setInterval(() => manager.sweep(), 60_000);
  sweeper.unref();

  return {
    app,
    hasClient,
    httpServer,
    io,
    manager,
    listen(port: number, host?: string): Promise<number> {
      return new Promise((resolve) => {
        httpServer.listen(port, host, () => {
          const address = httpServer.address();
          resolve(typeof address === 'object' && address ? address.port : port);
        });
      });
    },
    close(): Promise<void> {
      clearInterval(sweeper);
      manager.closeAll();
      return new Promise((resolve) => {
        void io.close(() => resolve());
      });
    },
  };
}
