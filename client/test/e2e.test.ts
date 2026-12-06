import { afterEach, describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { createGameServer } from '../../src/serveur/server';
import { createGameStore, memoryStorage, selectPhase, type GameStoreState } from '../src/store';

type Store = StoreApi<GameStoreState>;

const opened: { stores: Store[]; closers: (() => Promise<void>)[] } = { stores: [], closers: [] };

async function boot(config = {}) {
  const srv = createGameServer({ config: { reconnectGraceMs: 5_000, ...config }, clientDir: false });
  const port = await srv.listen(0, '127.0.0.1');
  opened.closers.push(() => srv.close());
  return `http://127.0.0.1:${port}`;
}

function newStore(url: string, storage = memoryStorage()): Store {
  const s = createGameStore({ url, storage, transports: ['websocket'] });
  opened.stores.push(s);
  return s;
}

async function until(pred: () => boolean, timeout = 8000): Promise<void> {
  const end = Date.now() + timeout;
  while (!pred()) {
    if (Date.now() > end) throw new Error('Délai dépassé');
    await new Promise((r) => setTimeout(r, 15));
  }
}

/** Fait jouer un store dès que c'est son tour, avec une carte au hasard. */
function autoplay(store: Store, rnd: () => number) {
  let lastTurn = -1;
  store.subscribe((s) => {
    const g = s.game;
    if (!g || g.status !== 'playing' || g.currentPlayerId !== s.session?.playerId || g.turn === lastTurn) return;
    lastTurn = g.turn;
    const card = g.hand[Math.floor(rnd() * g.hand.length)];
    void s.playCard(card, Math.floor(rnd() * 50));
  });
}

afterEach(async () => {
  opened.stores.forEach((s) => s.getState().logout());
  opened.stores.length = 0;
  for (const close of opened.closers.splice(0)) await close();
});

describe('front ↔ serveur réel', () => {
  it('joue une partie complète à 3 puis relance : le vainqueur commence', async () => {
    const url = await boot();
    const [a, b, c] = [newStore(url), newStore(url), newStore(url)];
    expect(selectPhase(a.getState())).toBe('login');

    expect(await a.getState().connect('Alpha')).toBe(true);
    expect(await b.getState().connect('Bravo')).toBe(true);
    expect(await c.getState().connect('Charlie')).toBe(true);
    expect(selectPhase(a.getState())).toBe('lobby');

    // Erreurs traduites
    expect(await b.getState().joinTable('ZZZZZZ')).toBe(false);
    expect(b.getState().toast?.text).toBe('Aucune table ne porte ce code.');

    expect(await a.getState().createTable(3)).toBe(true);
    await until(() => a.getState().table !== null);
    const code = a.getState().table!.code;
    expect(selectPhase(a.getState())).toBe('waiting');
    expect(await b.getState().joinTable(code.toLowerCase())).toBe(true);
    expect(await c.getState().joinTable(code)).toBe(true);
    await until(() => a.getState().table!.members.length === 3);

    expect(await b.getState().startGame()).toBe(false);
    expect(b.getState().toast?.text).toBe("Seul l'hôte de la table peut faire cela.");

    [a, b, c].forEach((s) => autoplay(s, Math.random));
    expect(await a.getState().startGame()).toBe(true);
    await until(() => [a, b, c].every((s) => s.getState().gameOver !== null), 15_000);

    const over = a.getState().gameOver!;
    expect([b, c].every((s) => s.getState().gameOver!.winnerId === over.winnerId)).toBe(true);
    expect(selectPhase(a.getState())).toBe('game');
    expect(a.getState().names[over.winnerId]).toBeTruthy();
    expect(a.getState().eliminations).toHaveLength(2);
    expect(new Set(a.getState().eliminations.map((e) => e.playerId)).size).toBe(2);
    await until(() => a.getState().table!.members.find((m) => m.playerId === over.winnerId)!.wins === 1);
    expect(a.getState().game!.status).toBe('finished');
    expect(a.getState().game!.hand.length).toBeLessThanOrEqual(3);

    // Nouvelle partie : l'état de fin est effacé et le vainqueur commence.
    expect(await a.getState().startGame()).toBe(true);
    await until(() => a.getState().game?.status === 'playing' && a.getState().gameOver === null);
    expect(a.getState().game!.turn).toBeGreaterThanOrEqual(1);
    await until(() => a.getState().game!.currentPlayerId === over.winnerId || a.getState().game!.turn > 1);
    expect(a.getState().eliminations.length).toBeLessThanOrEqual(2);
  });

  it('plus de décompte : la partie ne contient aucune échéance, le tour attend le joueur', async () => {
    const url = await boot();
    const [a, b] = [newStore(url), newStore(url)];
    await a.getState().connect('Alpha');
    await b.getState().connect('Bravo');
    await a.getState().createTable(2);
    await until(() => a.getState().table !== null);
    await b.getState().joinTable(a.getState().table!.code);
    await a.getState().startGame();
    await until(() => a.getState().game !== null);
    const g = a.getState().game!;
    expect('deadline' in g).toBe(false);
    expect(g.direction).toBe('anticlockwise');
    await new Promise((r) => setTimeout(r, 300));
    expect(a.getState().game!.status).toBe('playing');
    expect(a.getState().idleWarning).toBeNull();
  });

  it('partie solo contre des bots : un clic, les bots jouent seuls et sont reconnaissables', async () => {
    const url = await boot({ botDelayMinMs: 5, botDelayMaxMs: 10, botFastDelayMs: 5 });
    const a = newStore(url);
    autoplay(a, Math.random);
    await a.getState().connect('Alpha');
    expect(await a.getState().playSolo(3, 'hard')).toBe(true);
    await until(() => a.getState().game !== null);
    expect(selectPhase(a.getState())).toBe('game');
    const game = a.getState().game!;
    expect(game.players).toHaveLength(4);
    expect(game.players.filter((p) => p.isBot)).toHaveLength(3);
    expect(a.getState().table!.members.filter((m) => m.isBot && m.botLevel === 'hard')).toHaveLength(3);
    await until(() => a.getState().gameOver !== null, 15_000);
    expect(a.getState().eliminations.length).toBeGreaterThanOrEqual(1);
  });

  it('bots dans la salle d\'attente : ajout, retrait, exclusion d\'un joueur', async () => {
    const url = await boot();
    const [a, b] = [newStore(url), newStore(url)];
    await a.getState().connect('Alpha');
    await b.getState().connect('Bravo');
    await a.getState().createTable(4);
    await until(() => a.getState().table !== null);
    await b.getState().joinTable(a.getState().table!.code);
    await until(() => a.getState().table!.members.length === 2);

    expect(await b.getState().addBot('easy')).toBe(false);
    expect(b.getState().toast?.text).toBe("Seul l'hôte de la table peut faire cela.");
    expect(await a.getState().addBot('easy')).toBe(true);
    await until(() => a.getState().table!.members.length === 3);
    const bot = a.getState().table!.members.find((m) => m.isBot)!;
    expect(bot.botLevel).toBe('easy');
    expect(await a.getState().removeBot(bot.playerId)).toBe(true);
    await until(() => a.getState().table!.members.length === 2);

    expect(await a.getState().kickPlayer(b.getState().session!.playerId)).toBe(true);
    await until(() => selectPhase(b.getState()) === 'lobby');
    expect(b.getState().toast?.text).toBe("Vous avez été exclu de la table par l'hôte.");
  });

  it('relance d\'inactivité : le joueur absent la reçoit, « je suis là » la ferme, sinon il est éliminé', async () => {
    const url = await boot({ idleNudgeMs: 120, idleForfeitMs: 400 });
    const [a, b] = [newStore(url), newStore(url)];
    await a.getState().connect('Alpha');
    await b.getState().connect('Bravo');
    await a.getState().createTable(2);
    await until(() => a.getState().table !== null);
    await b.getState().joinTable(a.getState().table!.code);
    await a.getState().startGame();
    await until(() => a.getState().game !== null && b.getState().game !== null);
    const currentId = a.getState().game!.currentPlayerId!;
    const [idle, other] = currentId === a.getState().session!.playerId ? [a, b] : [b, a];

    await until(() => idle.getState().idleWarning !== null);
    expect(idle.getState().idleWarning!.forfeitInMs).toBe(280);
    await until(() => other.getState().game!.players.find((p) => p.playerId === currentId)!.idle);
    await idle.getState().stillHere();
    expect(idle.getState().idleWarning).toBeNull();
    await until(() => !other.getState().game!.players.find((p) => p.playerId === currentId)!.idle);

    // Sans nouvelle réponse : relance, puis élimination.
    await until(() => other.getState().gameOver !== null, 3000);
    expect(other.getState().gameOver!.winnerId).toBe(other.getState().session!.playerId);
    expect(other.getState().eliminations[0].reason).toBe('timeout');
  });

  it('reprise de session avec le jeton : table, partie et main restituées', async () => {
    const url = await boot();
    const [a, b] = [newStore(url), newStore(url)];
    await a.getState().connect('Alpha');
    await b.getState().connect('Bravo');
    await a.getState().createTable(2);
    await until(() => a.getState().table !== null);
    await b.getState().joinTable(a.getState().table!.code);
    await a.getState().startGame();
    await until(() => a.getState().game !== null);

    const copy = memoryStorage();
    copy.setItem('jeu49-token', a.getState().session!.token);
    const a2 = newStore(url, copy);
    expect(await a2.getState().resume()).toBe(true);
    expect(a2.getState().session!.playerId).toBe(a.getState().session!.playerId);
    expect(selectPhase(a2.getState())).toBe('game');
    expect(a2.getState().game!.hand).toHaveLength(3);
    expect(a2.getState().table!.status).toBe('playing');
  });

  it('jeton inconnu : session effacée et message clair', async () => {
    const url = await boot();
    const storage = memoryStorage();
    storage.setItem('jeu49-token', 'jeton-perime');
    const s = newStore(url, storage);
    expect(await s.getState().resume()).toBe(false);
    expect(storage.getItem('jeu49-token')).toBeNull();
    expect(s.getState().toast?.text).toBe('Votre session a expiré. Choisissez un pseudo pour recommencer.');
    expect(selectPhase(s.getState())).toBe('login');
  });

  it('pas de jeton enregistré : rien à reprendre', async () => {
    const url = await boot();
    expect(await newStore(url).getState().resume()).toBe(false);
  });

  it('pseudo invalide : refusé côté client, sans appel réseau', async () => {
    const url = await boot();
    const s = newStore(url);
    expect(await s.getState().connect('x')).toBe(false);
    expect(s.getState().toast?.text).toBe('Pseudo invalide : 2 à 16 lettres, chiffres, _ ou -.');
    expect(s.getState().connection).toBe('idle');
  });

  it('quitter la table ramène au salon', async () => {
    const url = await boot();
    const [a, b] = [newStore(url), newStore(url)];
    await a.getState().connect('Alpha');
    await b.getState().connect('Bravo');
    await a.getState().createTable(4);
    await until(() => a.getState().table !== null);
    await b.getState().joinTable(a.getState().table!.code);
    await until(() => a.getState().table!.members.length === 2);
    await b.getState().leaveTable();
    expect(selectPhase(b.getState())).toBe('lobby');
    await until(() => a.getState().table!.members.length === 1);
    expect(a.getState().table!.hostId).toBe(a.getState().session!.playerId);
  });

  it('serveur injoignable : message clair, pas de session', async () => {
    const s = createGameStore({ url: 'http://127.0.0.1:1', transports: ['websocket'] });
    opened.stores.push(s);
    expect(await s.getState().connect('Alpha')).toBe(false);
    expect(s.getState().toast?.text).toBe('Impossible de joindre le serveur. Vérifiez votre connexion.');
    expect(s.getState().connection).toBe('idle');
  });
});
