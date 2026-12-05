import { test } from 'node:test';
import assert from 'node:assert/strict';
import { io, type Socket } from 'socket.io-client';
import { mulberry32 } from '../engine.js';
import type { Rng } from '../types.js';
import type { Config } from './protocole.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createGameServer } from './server.js';

interface Client {
  socket: Socket;
  name: string;
  session: any;
  state: any;
  events: { event: string; data: any }[];
}

async function startServer(config: Partial<Config>) {
  const srv = createGameServer({ config, rng: mulberry32(7) });
  const port = await srv.listen(0, '127.0.0.1');
  return { srv, url: `http://127.0.0.1:${port}` };
}

async function connect(url: string, auth: Record<string, unknown>): Promise<Client> {
  const socket = io(url, { auth, transports: ['websocket'], forceNew: true, reconnection: false });
  const client: Client = { socket, name: String(auth.name ?? ''), session: null, state: null, events: [] };
  socket.onAny((event, data) => client.events.push({ event, data }));
  socket.on('game_state', (s) => (client.state = s));
  socket.on('game_started', (s) => (client.state = s));
  client.session = await new Promise((resolve, reject) => {
    socket.once('session', resolve);
    socket.once('connect_error', reject);
  });
  return client;
}

const call = (c: Client, event: string, payload?: unknown) =>
  new Promise<any>((resolve) => c.socket.emit(event, payload, resolve));

async function waitFor(c: Client, event: string, opts: { pred?: (d: any) => boolean; from?: number; timeout?: number } = {}) {
  const { pred = () => true, from = 0, timeout = 4000 } = opts;
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const hit = c.events.slice(from).find((e) => e.event === event && pred(e.data));
    if (hit) return hit.data;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`Délai dépassé en attendant « ${event} » pour ${c.name}`);
}

function autoplay(clients: Client[], rnd: Rng) {
  for (const cl of clients) {
    cl.socket.on('turn_started', (ev) => {
      if (ev.playerId !== cl.session.playerId) return;
      const hand: { id: string }[] = cl.state.hand;
      const card = hand[Math.floor(rnd() * hand.length)];
      cl.socket.emit('play_card', { cardId: card.id, jokerValue: Math.floor(rnd() * 50) }, () => {});
    });
  }
}

test('partie complète à 3 joueurs, puis nouvelle partie commencée par le vainqueur', async (t) => {
  const { srv, url } = await startServer({ turnMs: 10_000 });
  const clients: Client[] = [];
  t.after(async () => {
    clients.forEach((c) => c.socket.close());
    await srv.close();
  });
  const [a, b, c] = await Promise.all(['Alpha', 'Bravo', 'Charlie'].map((name) => connect(url, { name })));
  clients.push(a, b, c);

  assert.equal((await call(b, 'join_table', { code: 'ZZZZZZ' })).error.code, 'TABLE_NOT_FOUND');
  const created = await call(a, 'create_table', { maxPlayers: 3 });
  assert.equal(created.ok, true);
  const code: string = created.code;
  assert.match(code, /^[A-HJ-KM-NP-Z2-9]{6}$/);
  assert.equal((await call(b, 'join_table', { code: code.toLowerCase() })).ok, true);
  assert.equal((await call(c, 'join_table', { code })).ok, true);

  const d = await connect(url, { name: 'Delta' });
  clients.push(d);
  assert.equal((await call(d, 'join_table', { code })).error.code, 'TABLE_FULL');
  assert.equal((await call(b, 'start_game')).error.code, 'NOT_HOST');

  autoplay([a, b, c], mulberry32(3));
  assert.equal((await call(a, 'start_game')).ok, true);
  const over = await Promise.all([a, b, c].map((x) => waitFor(x, 'game_over', { timeout: 8000 })));
  const winnerId: string = over[0].winnerId;
  assert.ok(over.every((o) => o.winnerId === winnerId));
  assert.equal(Object.values(over[0].wins).reduce((s: number, n) => s + (n as number), 0), 1);

  // Confidentialité : aucune pioche, aucune main adverse, jamais plus de 3 cartes.
  for (const cl of [a, b, c]) {
    const states = cl.events.filter((e) => e.event === 'game_state' || e.event === 'game_started');
    assert.ok(states.length > 3);
    for (const { data } of states) {
      assert.ok(!('drawPile' in data));
      assert.ok(data.hand.length <= 3);
      assert.ok(data.players.every((p: object) => !('hand' in p)));
    }
  }

  // Nouvelle partie : le vainqueur commence.
  const from = a.events.length;
  assert.equal((await call(a, 'start_game')).ok, true);
  const first = await waitFor(a, 'turn_started', { from });
  assert.equal(first.playerId, winnerId);
  assert.equal(first.turn, 1);
  const over2 = await waitFor(a, 'game_over', { from, timeout: 8000 });
  assert.equal(Object.values(over2.wins).reduce((s: number, n) => s + (n as number), 0), 2);
});

test('reconnexion avec le jeton : session reprise, main et état restitués', async (t) => {
  const { srv, url } = await startServer({ turnMs: 10_000, reconnectGraceMs: 5_000 });
  const clients: Client[] = [];
  t.after(async () => {
    clients.forEach((c) => c.socket.close());
    await srv.close();
  });
  const a = await connect(url, { name: 'Alpha' });
  const b = await connect(url, { name: 'Bravo' });
  clients.push(a, b);
  const { code } = await call(a, 'create_table', { maxPlayers: 2 });
  await call(b, 'join_table', { code });
  await call(a, 'start_game');

  const from = a.events.length;
  b.socket.disconnect();
  await waitFor(a, 'table_updated', { from, pred: (v) => v.members.find((m: any) => m.name === 'Bravo')?.connected === false });

  const b2 = await connect(url, { token: b.session.token });
  clients.push(b2);
  assert.equal(b2.session.resumed, true);
  assert.equal(b2.session.playerId, b.session.playerId);
  assert.equal(b2.session.snapshot.table.status, 'playing');
  assert.equal(b2.session.snapshot.game.hand.length, 3);
  await waitFor(a, 'table_updated', { from, pred: (v) => v.members.find((m: any) => m.name === 'Bravo')?.connected === true });
});

test('C10 : sans retour avant la fin du délai, le joueur déconnecté est éliminé', async (t) => {
  const { srv, url } = await startServer({ turnMs: 5_000, reconnectGraceMs: 200, autoPlayDelayMs: 50 });
  const clients: Client[] = [];
  t.after(async () => {
    clients.forEach((c) => c.socket.close());
    await srv.close();
  });
  const a = await connect(url, { name: 'Alpha' });
  const b = await connect(url, { name: 'Bravo' });
  clients.push(a, b);
  const { code } = await call(a, 'create_table', {});
  await call(b, 'join_table', { code });
  await call(a, 'start_game');
  b.socket.disconnect();
  const elim = await waitFor(a, 'player_eliminated', { pred: (e) => e.playerId === b.session.playerId });
  assert.equal(elim.reason, 'disconnect');
  const over = await waitFor(a, 'game_over');
  assert.equal(over.winnerId, a.session.playerId);
});

test('C9 : deux délais consécutifs de 20 s (ici 100 ms) valent forfait', async (t) => {
  const { srv, url } = await startServer({ turnMs: 100, autoPlayDelayMs: 50, reconnectGraceMs: 5_000 });
  const clients: Client[] = [];
  t.after(async () => {
    clients.forEach((c) => c.socket.close());
    await srv.close();
  });
  const a = await connect(url, { name: 'Alpha' });
  const b = await connect(url, { name: 'Bravo' });
  clients.push(a, b);
  const { code } = await call(a, 'create_table', {});
  await call(b, 'join_table', { code });
  await call(a, 'start_game');
  const first = await waitFor(a, 'turn_started');
  const over = await waitFor(a, 'game_over');
  const elim = a.events.find((e) => e.event === 'player_eliminated')!.data;
  assert.equal(elim.reason, 'timeout');
  assert.equal(elim.playerId, first.playerId);
  assert.notEqual(over.winnerId, first.playerId);
  assert.equal(a.events.filter((e) => e.event === 'card_played').length, 2); // deux coups automatiques avant le forfait
});

test('erreurs : pseudo ou jeton invalide, table en cours, coup hors tour, charge', async (t) => {
  const { srv, url } = await startServer({ turnMs: 10_000 });
  const clients: Client[] = [];
  t.after(async () => {
    clients.forEach((c) => c.socket.close());
    await srv.close();
  });
  await assert.rejects(connect(url, { name: 'x' }), (e: Error) => e.message === 'INVALID_NAME');
  await assert.rejects(connect(url, {}), (e: Error) => e.message === 'INVALID_NAME');
  await assert.rejects(connect(url, { token: 'inconnu' }), (e: Error) => e.message === 'INVALID_TOKEN');

  const a = await connect(url, { name: 'Alpha' });
  const b = await connect(url, { name: 'Bravo' });
  const c = await connect(url, { name: 'Charlie' });
  clients.push(a, b, c);
  const { code } = await call(a, 'create_table', {});
  await call(b, 'join_table', { code });
  await call(a, 'start_game');
  assert.equal((await call(c, 'join_table', { code })).error.code, 'GAME_IN_PROGRESS');
  assert.equal((await call(c, 'play_card', { cardId: '1S' })).error.code, 'NOT_IN_TABLE');

  const first = await waitFor(a, 'turn_started');
  const idle = first.playerId === a.session.playerId ? b : a;
  const hand = idle.state.hand;
  assert.equal((await call(idle, 'play_card', { cardId: hand[0].id, jokerValue: 5 })).error.code, 'NOT_YOUR_TURN');
  assert.equal((await call(a, 'play_card', 42)).error.code, 'INVALID_PAYLOAD');

  const burst = await Promise.all(Array.from({ length: 45 }, () => call(c, 'get_state')));
  assert.ok(burst.some((r) => r.ok === false && r.error.code === 'RATE_LIMITED'));
});

test('/health répond et /debug sert la page de test', async (t) => {
  const { srv, url } = await startServer({});
  t.after(() => srv.close());
  const health = await (await fetch(`${url}/health`)).json();
  assert.equal(health.status, 'ok');
  const page = await fetch(`${url}/debug`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Jeu 49/);
});

test('le front compilé est servi à la racine, avec repli sur index.html, sans gêner /health ni Socket.io', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jeu49-dist-'));
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Jeu 49 front</title><div id="root"></div>');
  const srv = createGameServer({ clientDir: dir });
  const port = await srv.listen(0, '127.0.0.1');
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${port}`;
  assert.match(await (await fetch(`${base}/`)).text(), /Jeu 49 front/);
  assert.match(await (await fetch(`${base}/?table=K7M2QX`)).text(), /Jeu 49 front/);
  assert.equal((await (await fetch(`${base}/health`)).json()).status, 'ok');
  const sio = await fetch(`${base}/socket.io/?EIO=4&transport=polling`);
  assert.equal(sio.status, 200);
  assert.doesNotMatch(await sio.text(), /Jeu 49 front/);
});
