import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeNewTotal, mulberry32 } from '../engine.js';
import type { Card } from '../types.js';
import { ServerError, type Config } from './protocole.js';
import { TableManager, type Clock } from './tables.js';

class FakeClock implements Clock {
  t = 1_000_000;
  private id = 0;
  private timers = new Map<number, { at: number; fn: () => void }>();
  now() { return this.t; }
  setTimeout(fn: () => void, ms: number) {
    const id = ++this.id;
    this.timers.set(id, { at: this.t + ms, fn });
    return id;
  }
  clearTimeout(h: unknown) { this.timers.delete(h as number); }
  advance(ms: number) {
    const target = this.t + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void }] | undefined;
      for (const e of this.timers) if (e[1].at <= target && (!next || e[1].at < next[1].at)) next = e;
      if (!next) break;
      this.timers.delete(next[0]);
      this.t = next[1].at;
      next[1].fn();
    }
    this.t = target;
  }
}

interface Evt { to: string; event: string; payload: any }

function setup(config: Partial<Config> = {}) {
  const clock = new FakeClock();
  const log: Evt[] = [];
  const m = new TableManager({
    emitter: { toPlayer: (to, event, payload) => void log.push({ to, event, payload }) },
    clock,
    config,
    rng: mulberry32(11),
  });
  const user = (name: string) => {
    const { session } = m.openSession({ name });
    m.onReconnect(session.playerId);
    return session;
  };
  return { m, clock, log, user };
}

const throwsCode = (fn: () => unknown, code: string) =>
  assert.throws(fn, (e: unknown) => e instanceof ServerError && e.code === code);

/** Coup qui ne fait jamais dépasser 49 si c'est possible. */
function safeMove(m: TableManager, id: string) {
  const g = m.snapshotFor(id).game!;
  const card = g.hand.find((c: Card) => computeNewTotal(g.total, c, g.total) <= 49) ?? g.hand[0];
  return { cardId: card.id, jokerValue: g.total };
}

function twoPlayers(config: Partial<Config> = {}) {
  const s = setup(config);
  const a = s.user('Alpha');
  const b = s.user('Bravo');
  const code = s.m.createTable(a.playerId, {});
  s.m.joinTable(b.playerId, code);
  s.m.startGame(a.playerId);
  const current = s.m.snapshotFor(a.playerId).game!.currentPlayerId!;
  const other = current === a.playerId ? b.playerId : a.playerId;
  return { ...s, a, b, code, current, other };
}

test('sessions : pseudo validé, reprise par jeton, jeton invalide refusé', () => {
  const { m } = setup();
  for (const bad of ['a', 'x'.repeat(17), 'pseudo avec espace', 'a!b', 123, undefined]) {
    throwsCode(() => m.openSession({ name: bad }), 'INVALID_NAME');
  }
  const first = m.openSession({ name: '  Éloïse_49 ' });
  assert.equal(first.session.name, 'Éloïse_49');
  assert.equal(first.resumed, false);
  const again = m.openSession({ token: first.session.token });
  assert.equal(again.resumed, true);
  assert.equal(again.session.playerId, first.session.playerId);
  throwsCode(() => m.openSession({ token: 'faux' }), 'INVALID_TOKEN');
});

test('tables : code de 6 caractères, erreurs de création et d\'accès', () => {
  const { m, user } = setup();
  const a = user('Alpha');
  const b = user('Bravo');
  const c = user('Charlie');
  for (const bad of [1, 9, 3.5, '4']) throwsCode(() => m.createTable(a.playerId, { maxPlayers: bad }), 'INVALID_MAX_PLAYERS');
  const code = m.createTable(a.playerId, { maxPlayers: 2 });
  assert.match(code, /^[A-HJ-KM-NP-Z2-9]{6}$/);
  throwsCode(() => m.createTable(a.playerId, {}), 'ALREADY_IN_TABLE');
  throwsCode(() => m.joinTable(b.playerId, 'ZZZZZZ'), 'TABLE_NOT_FOUND');
  assert.equal(m.joinTable(b.playerId, ` ${code.toLowerCase()} `), code);
  throwsCode(() => m.joinTable(c.playerId, code), 'TABLE_FULL');
  const code2 = m.createTable(c.playerId, {});
  const d = user('charlie'); // même pseudo que Charlie, sans tenir compte de la casse
  throwsCode(() => m.joinTable(d.playerId, code2), 'NAME_TAKEN');
});

test('startGame : réservé à l\'hôte, 2 joueurs minimum, annonce le tour avec une échéance de 20 s', () => {
  const { m, user, log, clock } = setup();
  const a = user('Alpha');
  const b = user('Bravo');
  const code = m.createTable(a.playerId, {});
  throwsCode(() => m.startGame(a.playerId), 'NOT_ENOUGH_PLAYERS');
  m.joinTable(b.playerId, code);
  throwsCode(() => m.startGame(b.playerId), 'NOT_HOST');
  m.startGame(a.playerId);
  throwsCode(() => m.startGame(a.playerId), 'GAME_IN_PROGRESS');
  throwsCode(() => m.joinTable(user('Charlie').playerId, code), 'GAME_IN_PROGRESS');
  for (const p of [a, b]) {
    const started = log.find((e) => e.to === p.playerId && e.event === 'game_started')!;
    assert.equal(started.payload.hand.length, 3);
    assert.equal(started.payload.total, 0);
    // L'échéance du 1er tour est déjà dans game_started (le chronomètre du client peut démarrer tout de suite).
    assert.equal(started.payload.deadline, clock.now() + 20_000);
    assert.equal(started.payload.serverTime, clock.now());
  }
  const turn = log.find((e) => e.event === 'turn_started')!;
  assert.equal(turn.payload.deadline, clock.now() + 20_000);
});

test('confidentialité : ni pioche ni main adverse dans les messages envoyés', () => {
  const { log, a, b } = twoPlayers();
  const views = log.filter((e) => e.event === 'game_started' || e.event === 'game_state');
  assert.ok(views.length >= 2);
  for (const v of views) {
    const json = JSON.stringify(v.payload);
    assert.ok(!json.includes('drawPile'));
    assert.ok(v.payload.players.every((p: object) => !('hand' in p)));
  }
  const ha = log.find((e) => e.to === a.playerId && e.event === 'game_started')!.payload.hand.map((c: Card) => c.id);
  const hb = log.find((e) => e.to === b.playerId && e.event === 'game_started')!.payload.hand.map((c: Card) => c.id);
  assert.equal(new Set([...ha, ...hb]).size, 6);
});

test('un coup valide passe la main, remet le compteur de délais à zéro et publie la dernière carte', () => {
  const { m, current, other } = twoPlayers();
  const move = safeMove(m, current);
  m.play(current, move);
  const g = m.snapshotFor(other).game!;
  assert.equal(g.currentPlayerId, other);
  assert.equal(g.lastPlayed!.id, move.cardId);
  assert.equal(g.turn, 2);
  throwsCode(() => m.play(current, safeMove(m, current)), 'NOT_YOUR_TURN');
  throwsCode(() => m.play(other, { cardId: 'XX' }), 'CARD_NOT_IN_HAND');
  throwsCode(() => m.play(other, 'n\'importe quoi'), 'INVALID_PAYLOAD');
  throwsCode(() => m.play(other, { cardId: 5 }), 'INVALID_PAYLOAD');
});

test('C9 : 1er délai = coup automatique, 2e délai consécutif = forfait, l\'adversaire gagne', () => {
  const { m, clock, log, current, other } = twoPlayers();
  clock.advance(20_000); // 1er délai du joueur courant : coup automatique
  assert.equal(m.snapshotFor(other).game!.currentPlayerId, other);
  assert.ok(log.some((e) => e.event === 'card_played' && e.payload.playerId === current));
  clock.advance(20_000); // délai de l'autre joueur : coup automatique
  assert.equal(m.snapshotFor(other).game!.currentPlayerId, current);
  clock.advance(20_000); // 2e délai consécutif du premier : forfait
  const g = m.snapshotFor(other).game!;
  assert.equal(g.status, 'finished');
  assert.equal(g.winnerId, other);
  assert.ok(log.some((e) => e.event === 'player_eliminated' && e.payload.playerId === current && e.payload.reason === 'timeout'));
  const over = log.filter((e) => e.event === 'game_over');
  assert.ok(over.length >= 1);
  assert.deepEqual(over[0].payload.wins, { [other]: 1 });
});

test('C9 : un coup volontaire remet le compteur de délais à zéro', () => {
  const { m, clock, current, other } = twoPlayers();
  clock.advance(20_000); // délai n°1 de current
  m.play(other, safeMove(m, other));
  m.play(current, safeMove(m, current)); // remet le compteur à zéro
  m.play(other, safeMove(m, other));
  clock.advance(20_000); // nouveau délai n°1 de current : pas de forfait
  const g = m.snapshotFor(other).game!;
  assert.equal(g.status, 'playing');
  assert.equal(g.players.find((p) => p.playerId === current)!.status, 'active');
});

test('C10 : joueur déconnecté = coups automatiques, puis forfait à la fin des 60 s', () => {
  const { m, clock, log, current, other } = twoPlayers({ turnMs: 1_000_000 });
  m.onDisconnect(current);
  clock.advance(1_500); // son tour est joué automatiquement après le court délai
  assert.equal(m.snapshotFor(other).game!.currentPlayerId, other);
  assert.ok(log.some((e) => e.event === 'card_played' && e.payload.playerId === current));
  clock.advance(58_000); // 59,5 s après la déconnexion : le délai de 60 s n'est pas écoulé
  assert.equal(m.snapshotFor(other).game!.status, 'playing');
  clock.advance(500); // 60 s exactement

  const g = m.snapshotFor(other).game!;
  assert.equal(g.status, 'finished');
  assert.equal(g.winnerId, other);
  assert.ok(log.some((e) => e.event === 'player_eliminated' && e.payload.playerId === current && e.payload.reason === 'disconnect'));
});

test('C10 : revenir avant 60 s annule le forfait', () => {
  const { m, clock, current, other } = twoPlayers({ turnMs: 1_000_000 });
  m.onDisconnect(current);
  clock.advance(30_000);
  m.onReconnect(current);
  clock.advance(120_000);
  const g = m.snapshotFor(other).game!;
  assert.equal(g.status, 'playing');
  assert.equal(g.players.find((p) => p.playerId === current)!.status, 'active');
  assert.equal(g.hand.length, 3);
});

test('quitter en cours de partie = forfait ; le parti est retiré de la table et l\'hôte est transmis', () => {
  const s = setup();
  const a = s.user('Alpha');
  const b = s.user('Bravo');
  const code = s.m.createTable(a.playerId, {});
  s.m.joinTable(b.playerId, code);
  s.m.startGame(a.playerId);
  s.m.leaveTable(a.playerId); // a est l'hôte
  const snap = s.m.snapshotFor(b.playerId);
  assert.equal(snap.game!.status, 'finished');
  assert.equal(snap.game!.winnerId, b.playerId);
  assert.equal(snap.table!.hostId, b.playerId);
  assert.deepEqual(snap.table!.members.map((x) => x.name), ['Bravo']);
  assert.equal(snap.table!.members[0].wins, 1);
  assert.deepEqual(s.m.snapshotFor(a.playerId), { table: null, game: null });
  s.m.leaveTable(b.playerId);
  assert.equal(s.m.stats().tables, 0);
});

test('nouvelle partie : le vainqueur précédent commence, les victoires s\'accumulent', () => {
  const { m, clock, a, b, other } = twoPlayers();
  clock.advance(20_000);
  clock.advance(20_000);
  clock.advance(20_000);
  assert.equal(m.snapshotFor(a.playerId).game!.winnerId, other);
  m.startGame(a.playerId);
  const g = m.snapshotFor(a.playerId).game!;
  assert.equal(g.status, 'playing');
  assert.equal(g.currentPlayerId, other); // le vainqueur commence
  assert.equal(g.turn, 1);
  assert.equal(g.total, 0);
  const wins = m.snapshotFor(b.playerId).table!.members.find((x) => x.playerId === other)!.wins;
  assert.equal(wins, 1);
});

test('la nouvelle partie ne retient que les joueurs connectés', () => {
  const { m, user } = setup();
  const a = user('Alpha');
  const b = user('Bravo');
  const c = user('Charlie');
  const code = m.createTable(a.playerId, {});
  m.joinTable(b.playerId, code);
  m.joinTable(c.playerId, code);
  m.onDisconnect(c.playerId);
  m.startGame(a.playerId);
  const g = m.snapshotFor(a.playerId).game!;
  assert.deepEqual(g.players.map((p) => p.name).sort(), ['Alpha', 'Bravo']);
});

test('l\'hôte qui part en salle d\'attente transmet la table au joueur connecté suivant', () => {
  const { m, user } = setup();
  const a = user('Alpha');
  const b = user('Bravo');
  const code = m.createTable(a.playerId, {});
  m.joinTable(b.playerId, code);
  m.leaveTable(a.playerId);
  assert.equal(m.snapshotFor(b.playerId).table!.hostId, b.playerId);
});

test('hors partie : une déconnexion de plus de 60 s retire le joueur de la table', () => {
  const { m, clock, user } = setup();
  const a = user('Alpha');
  const b = user('Bravo');
  const code = m.createTable(a.playerId, {});
  m.joinTable(b.playerId, code);
  m.onDisconnect(b.playerId);
  clock.advance(60_000);
  assert.deepEqual(m.snapshotFor(a.playerId).table!.members.map((x) => x.name), ['Alpha']);
});

test('sweep : une session inactive sans table est oubliée après 30 minutes', () => {
  const { m, clock } = setup();
  const { session } = m.openSession({ name: 'Zed' });
  m.onReconnect(session.playerId);
  m.onDisconnect(session.playerId);
  assert.equal(m.sweep(), 0);
  clock.advance(31 * 60_000);
  assert.equal(m.sweep(), 1);
  throwsCode(() => m.openSession({ token: session.token }), 'INVALID_TOKEN');
});

test('hors table : jouer ou lancer est refusé', () => {
  const { m, user } = setup();
  const a = user('Alpha');
  throwsCode(() => m.play(a.playerId, { cardId: '1S' }), 'NOT_IN_TABLE');
  throwsCode(() => m.startGame(a.playerId), 'NOT_IN_TABLE');
  throwsCode(() => m.leaveTable(a.playerId), 'NOT_IN_TABLE');
  const code = m.createTable(a.playerId, {});
  assert.ok(code);
  throwsCode(() => m.play(a.playerId, { cardId: '1S' }), 'GAME_NOT_PLAYING');
});
