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
  pending() { return this.timers.size; }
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

// ---------- sessions et tables ----------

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

test('startGame : réservé à l\'hôte, 2 joueurs minimum, annonce le tour, aucune échéance', () => {
  const { m, user, log } = setup();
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
    assert.ok(!('deadline' in started.payload), 'plus de décompte de tour');
    assert.ok(!('serverTime' in started.payload));
  }
  const turn = log.find((e) => e.event === 'turn_started')!;
  assert.deepEqual(Object.keys(turn.payload).sort(), ['playerId', 'turn']);
});

test('confidentialité : ni pioche ni main adverse dans les messages envoyés', () => {
  const { log, a, b } = twoPlayers();
  const views = log.filter((e) => e.event === 'game_started' || e.event === 'game_state');
  assert.ok(views.length >= 2);
  for (const v of views) {
    assert.ok(!JSON.stringify(v.payload).includes('drawPile'));
    assert.ok(v.payload.players.every((p: object) => !('hand' in p)));
  }
  const ha = log.find((e) => e.to === a.playerId && e.event === 'game_started')!.payload.hand.map((c: Card) => c.id);
  const hb = log.find((e) => e.to === b.playerId && e.event === 'game_started')!.payload.hand.map((c: Card) => c.id);
  assert.equal(new Set([...ha, ...hb]).size, 6);
});

test('un coup valide passe la main et publie la dernière carte', () => {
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

// ---------- plus de décompte : filet d'inactivité ----------

test('sans décompte : on peut réfléchir 2 min 59 sans rien déclencher', () => {
  const { m, clock, log, other } = twoPlayers();
  clock.advance(179_000);
  assert.equal(m.snapshotFor(other).game!.status, 'playing');
  assert.ok(!log.some((e) => e.event === 'idle_warning' || e.event === 'card_played'));
});

test('filet d\'inactivité : relance à 3 min, élimination à 5 min, l\'adversaire gagne', () => {
  const { m, clock, log, current, other } = twoPlayers();
  clock.advance(180_000);
  const warn = log.find((e) => e.event === 'idle_warning')!;
  assert.equal(warn.to, current);
  assert.deepEqual(warn.payload, { forfeitInMs: 120_000 });
  for (const id of [current, other]) {
    assert.equal(m.snapshotFor(id).game!.players.find((p) => p.playerId === current)!.idle, true);
  }
  clock.advance(119_000);
  assert.equal(m.snapshotFor(other).game!.status, 'playing');
  clock.advance(1_000);
  const g = m.snapshotFor(other).game!;
  assert.equal(g.status, 'finished');
  assert.equal(g.winnerId, other);
  assert.ok(log.some((e) => e.event === 'player_eliminated' && e.payload.playerId === current && e.payload.reason === 'timeout'));
  assert.deepEqual(log.find((e) => e.event === 'game_over')!.payload.wins, { [other]: 1 });
});

test('« Je suis là » remet le filet à zéro', () => {
  const { m, clock, log, current, other } = twoPlayers();
  clock.advance(180_000);
  m.stillHere(current);
  assert.equal(m.snapshotFor(other).game!.players.find((p) => p.playerId === current)!.idle, false);
  clock.advance(179_000);
  assert.equal(m.snapshotFor(other).game!.status, 'playing');
  clock.advance(1_000); // nouvelle relance
  assert.equal(log.filter((e) => e.event === 'idle_warning').length, 2);
  clock.advance(120_000);
  assert.equal(m.snapshotFor(other).game!.status, 'finished');
});

test('jouer efface la relance, et le joueur suivant repart d\'un filet neuf', () => {
  const { m, clock, current, other } = twoPlayers();
  clock.advance(180_000);
  m.play(current, safeMove(m, current));
  assert.ok(m.snapshotFor(other).game!.players.every((p) => !p.idle));
  clock.advance(170_000);
  assert.equal(m.snapshotFor(other).game!.status, 'playing');
  assert.equal(m.snapshotFor(other).game!.currentPlayerId, other);
});

// ---------- C10 : déconnexion ----------

test('C10 : joueur déconnecté = coup automatique, puis forfait à la fin des 60 s', () => {
  const { m, clock, log, current, other } = twoPlayers();
  m.onDisconnect(current);
  clock.advance(1_500);
  assert.equal(m.snapshotFor(other).game!.currentPlayerId, other);
  assert.ok(log.some((e) => e.event === 'card_played' && e.payload.playerId === current));
  clock.advance(58_000);
  assert.equal(m.snapshotFor(other).game!.status, 'playing');
  clock.advance(500); // 60 s exactement
  const g = m.snapshotFor(other).game!;
  assert.equal(g.status, 'finished');
  assert.equal(g.winnerId, other);
  assert.ok(log.some((e) => e.event === 'player_eliminated' && e.payload.playerId === current && e.payload.reason === 'disconnect'));
});

test('C10 : revenir avant 60 s annule le forfait', () => {
  const { m, clock, current, other } = twoPlayers();
  m.onDisconnect(current);
  clock.advance(30_000);
  m.onReconnect(current);
  clock.advance(100_000);
  const g = m.snapshotFor(other).game!;
  assert.equal(g.status, 'playing');
  assert.equal(g.players.find((p) => p.playerId === current)!.status, 'active');
  assert.equal(g.hand.length, 3);
});

// ---------- départs, exclusion, nouvelle partie ----------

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
  clock.advance(300_000); // le joueur courant, inactif, est éliminé
  assert.equal(m.snapshotFor(a.playerId).game!.winnerId, other);
  m.startGame(a.playerId);
  const g = m.snapshotFor(a.playerId).game!;
  assert.equal(g.status, 'playing');
  assert.equal(g.currentPlayerId, other); // le vainqueur commence
  assert.equal(g.turn, 1);
  assert.equal(g.total, 0);
  assert.equal(m.snapshotFor(b.playerId).table!.members.find((x) => x.playerId === other)!.wins, 1);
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
  assert.deepEqual(m.snapshotFor(a.playerId).game!.players.map((p) => p.name).sort(), ['Alpha', 'Bravo']);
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

test('exclusion : l\'hôte retire un joueur de la salle d\'attente, le joueur est prévenu', () => {
  const { m, user, log } = setup();
  const a = user('Alpha');
  const b = user('Bravo');
  const code = m.createTable(a.playerId, {});
  m.joinTable(b.playerId, code);
  throwsCode(() => m.kickPlayer(b.playerId, a.playerId), 'NOT_HOST');
  throwsCode(() => m.kickPlayer(a.playerId, a.playerId), 'CANNOT_KICK_SELF');
  throwsCode(() => m.kickPlayer(a.playerId, 'inconnu'), 'UNKNOWN_PLAYER');
  m.kickPlayer(a.playerId, b.playerId);
  assert.ok(log.some((e) => e.to === b.playerId && e.event === 'kicked'));
  assert.deepEqual(m.snapshotFor(b.playerId), { table: null, game: null });
  assert.deepEqual(m.snapshotFor(a.playerId).table!.members.map((x) => x.name), ['Alpha']);
  assert.equal(m.joinTable(b.playerId, code), code); // il peut revenir
});

test('exclusion en cours de partie = élimination « kicked », l\'autre joueur gagne', () => {
  const { m, a, b, log } = twoPlayers();
  m.kickPlayer(a.playerId, b.playerId);
  assert.ok(log.some((e) => e.event === 'player_eliminated' && e.payload.playerId === b.playerId && e.payload.reason === 'kicked'));
  assert.equal(m.snapshotFor(a.playerId).game!.winnerId, a.playerId);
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

// ---------- bots ----------

const FAST = { botDelayMinMs: 100, botDelayMaxMs: 100, botFastDelayMs: 50 };

test('bots : création d\'une table avec 3 bots, noms uniques, niveau et drapeau visibles', () => {
  const { m, user } = setup(FAST);
  const a = user('Alpha');
  const code = m.createTable(a.playerId, { maxPlayers: 4, bots: { count: 3, level: 'hard' } });
  assert.ok(code);
  const members = m.snapshotFor(a.playerId).table!.members;
  assert.equal(members.length, 4);
  const bots = members.filter((x) => x.isBot);
  assert.equal(bots.length, 3);
  assert.ok(bots.every((b) => b.botLevel === 'hard' && b.connected && b.playerId.startsWith('bot-')));
  assert.equal(new Set(members.map((x) => x.name.toLowerCase())).size, 4);
  assert.equal(members.find((x) => x.playerId === a.playerId)!.isBot, false);
});

test('bots : nombre et niveau validés (1 à 7 bots, jamais plus que les places libres)', () => {
  const { m, user } = setup(FAST);
  const a = user('Alpha');
  for (const bad of [0, 8, 2.5, '3', undefined]) {
    throwsCode(() => m.createTable(a.playerId, { bots: { count: bad } }), 'INVALID_BOT_COUNT');
  }
  throwsCode(() => m.createTable(a.playerId, { maxPlayers: 3, bots: { count: 3 } }), 'INVALID_BOT_COUNT');
  throwsCode(() => m.createTable(a.playerId, { bots: { count: 2, level: 'expert' } }), 'INVALID_BOT_LEVEL');
  const code = m.createTable(a.playerId, { bots: { count: 7 } }); // 1 humain + 7 bots = 8
  assert.ok(code);
  assert.equal(m.snapshotFor(a.playerId).table!.members.length, 8);
});

test('bots : ajout et retrait par l\'hôte, places limitées, pas pendant une partie', () => {
  const { m, user } = setup(FAST);
  const a = user('Alpha');
  const b = user('Bravo');
  const code = m.createTable(a.playerId, { maxPlayers: 3 });
  m.joinTable(b.playerId, code);
  throwsCode(() => m.addBot(b.playerId, {}), 'NOT_HOST');
  throwsCode(() => m.addBot(a.playerId, { level: 'nul' }), 'INVALID_BOT_LEVEL');
  m.addBot(a.playerId, { level: 'easy' });
  throwsCode(() => m.addBot(a.playerId, {}), 'TABLE_FULL');
  const bot = m.snapshotFor(a.playerId).table!.members.find((x) => x.isBot)!;
  assert.equal(bot.botLevel, 'easy');
  throwsCode(() => m.removeBot(a.playerId, b.playerId), 'NOT_A_BOT'); // un humain n'est pas un bot
  throwsCode(() => m.removeBot(b.playerId, bot.playerId), 'NOT_HOST');
  m.removeBot(a.playerId, bot.playerId);
  assert.equal(m.snapshotFor(a.playerId).table!.members.length, 2);
  m.addBot(a.playerId, {});
  m.startGame(a.playerId);
  throwsCode(() => m.addBot(a.playerId, {}), 'GAME_IN_PROGRESS');
});

test('bots : un humain ne peut pas prendre le pseudo d\'un bot', () => {
  const { m, user } = setup(FAST);
  const a = user('Alpha');
  const code = m.createTable(a.playerId, { bots: { count: 2 } });
  const botName = m.snapshotFor(a.playerId).table!.members.find((x) => x.isBot)!.name;
  const intruder = m.openSession({ name: botName.replace(/[^\p{L}\p{N}_-]/gu, '') }).session;
  m.onReconnect(intruder.playerId);
  if (/^[\p{L}\p{N}_-]{2,16}$/u.test(botName)) throwsCode(() => m.joinTable(intruder.playerId, code), 'NAME_TAKEN');
});

test('partie solo : 1 humain + 3 bots jouent jusqu\'au bout, sans jamais voir la main des bots', () => {
  const { m, clock, log, user } = setup(FAST);
  const me = user('Alpha');
  m.createTable(me.playerId, { maxPlayers: 4, bots: { count: 3, level: 'normal' } });
  m.startGame(me.playerId);
  for (let i = 0; i < 4000 && m.snapshotFor(me.playerId).game!.status === 'playing'; i++) {
    const g = m.snapshotFor(me.playerId).game!;
    if (g.currentPlayerId === me.playerId) m.play(me.playerId, safeMove(m, me.playerId));
    else clock.advance(150);
  }
  const end = m.snapshotFor(me.playerId);
  assert.equal(end.game!.status, 'finished');
  assert.ok(end.game!.winnerId);
  assert.equal(end.table!.members.reduce((s, x) => s + x.wins, 0), 1);
  assert.ok(log.every((e) => !e.to.startsWith('bot-')), 'rien n\'est envoyé aux bots');
  const states = log.filter((e) => e.event === 'game_state');
  assert.ok(states.length > 5);
  assert.ok(states.every((e) => e.payload.players.every((p: object) => !('hand' in p)) && e.payload.hand.length <= 3));
  assert.ok(end.game!.players.filter((p) => p.isBot).length === 3);
});

test('bots : un bot joue seul après un délai « humain », pas instantanément', () => {
  const { m, clock, log, user } = setup(FAST);
  const me = user('Alpha');
  m.createTable(me.playerId, { maxPlayers: 2, bots: { count: 1 } });
  m.startGame(me.playerId);
  // Si le bot commence, il ne joue qu'après 100 ms ; sinon c'est à l'humain.
  const first = m.snapshotFor(me.playerId).game!.currentPlayerId!;
  if (first !== me.playerId) {
    assert.ok(!log.some((e) => e.event === 'card_played'));
    clock.advance(99);
    assert.ok(!log.some((e) => e.event === 'card_played'));
    clock.advance(1);
    assert.ok(log.some((e) => e.event === 'card_played' && e.payload.playerId === first));
  } else {
    m.play(me.playerId, safeMove(m, me.playerId));
    assert.ok(!log.some((e) => e.event === 'card_played' && e.payload.playerId !== me.playerId));
    clock.advance(100);
    assert.ok(log.some((e) => e.event === 'card_played' && e.payload.playerId !== me.playerId));
  }
});

test('bots : sans humain à la table, la table est supprimée et plus rien ne tourne', () => {
  const { m, clock, log, user } = setup(FAST);
  const me = user('Alpha');
  m.createTable(me.playerId, { maxPlayers: 4, bots: { count: 3 } });
  m.startGame(me.playerId);
  m.leaveTable(me.playerId);
  assert.equal(m.stats().tables, 0);
  const before = log.length;
  clock.advance(60_000);
  assert.equal(log.length, before);
  assert.equal(clock.pending(), 0);
});

test('bots : l\'hôte humain qui part transmet la table à l\'autre humain, pas à un bot', () => {
  const { m, user } = setup(FAST);
  const a = user('Alpha');
  const b = user('Bravo');
  const code = m.createTable(a.playerId, { maxPlayers: 4, bots: { count: 1 } });
  m.joinTable(b.playerId, code);
  m.leaveTable(a.playerId);
  const t = m.snapshotFor(b.playerId).table!;
  assert.equal(t.hostId, b.playerId);
  assert.ok(t.members.some((x) => x.isBot));
});

test('bots : quand plus aucun humain n\'est en lice, ils finissent la partie vite', () => {
  const { m, clock, log, user } = setup({ botDelayMinMs: 1_000, botDelayMaxMs: 1_000, botFastDelayMs: 10 });
  const me = user('Alpha');
  m.createTable(me.playerId, { maxPlayers: 4, bots: { count: 3, level: 'easy' } });
  m.startGame(me.playerId);
  const view = () => m.snapshotFor(me.playerId).game!;
  const mine = () => view().players.find((p) => p.playerId === me.playerId)!;

  // L'humain cherche à se faire éliminer (il joue une carte perdante dès qu'il en a une).
  for (let i = 0; i < 800 && view().status === 'playing' && mine().status === 'active'; i++) {
    const g = view();
    if (g.currentPlayerId === me.playerId) {
      const crash = g.hand.find((c) => c.rank !== 'JOKER' && computeNewTotal(g.total, c) > 49);
      m.play(me.playerId, crash ? { cardId: crash.id } : safeMove(m, me.playerId));
    } else clock.advance(1_000);
  }
  assert.equal(view().status, 'playing', 'la partie doit durer jusqu\'à l\'élimination de l\'humain');
  assert.equal(mine().status, 'eliminated');

  // Désormais plus d'humain en lice : un bot joue toutes les 10 ms au lieu de 1 s.
  const played = () => log.filter((e) => e.event === 'card_played').length;
  const before = played();
  clock.advance(50);
  assert.ok(played() - before >= 3, 'les bots doivent s\'accélérer');
  for (let i = 0; i < 2000 && view().status === 'playing'; i++) clock.advance(10);
  assert.equal(view().status, 'finished');
});
