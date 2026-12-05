import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EngineError, RULES, autoMove, computeNewTotal, createDeck, forfeitPlayer, mulberry32, newGame, playCard, shuffle,
} from './engine.js';
import { assertInvariants } from './invariants.js';
import type { Card, GameState, Rank, Suit } from './types.js';

// ---------- outils ----------
function c(id: string): Card {
  if (id.startsWith('JK')) return { id, rank: 'JOKER', suit: null };
  return { id, rank: Number(id.slice(0, -1)) as Rank, suit: id.slice(-1) as Suit };
}

function st(o: {
  total?: number;
  players: [string, string[]][];
  draw?: string[];
  discard?: string[];
  current?: number;
}): GameState {
  return {
    status: 'playing',
    players: o.players.map(([id, hand]) => ({ id, status: 'active' as const, hand: hand.map(c) })),
    drawPile: (o.draw ?? []).map(c),
    discardPile: (o.discard ?? []).map(c),
    total: o.total ?? 0,
    currentIndex: o.current ?? 0,
    winnerId: null,
    turn: 1,
  };
}

const THREE = (id: string, hand = ['1S', '2S', '3S']): [string, string[]] => [id, hand];
const throwsCode = (fn: () => unknown, code: string) =>
  assert.throws(fn, (e: unknown) => e instanceof EngineError && e.code === code);

// ---------- paquet et mise en place ----------
test('le paquet compte 42 cartes : 4 exemplaires de 1 à 10 (un par enseigne) + 2 Jokers', () => {
  const deck = createDeck();
  assert.equal(deck.length, 42);
  assert.equal(new Set(deck.map((x) => x.id)).size, 42);
  for (let r = 1; r <= 10; r++) {
    const same = deck.filter((x) => x.rank === r);
    assert.equal(same.length, 4);
    assert.deepEqual(new Set(same.map((x) => x.suit)), new Set(['S', 'H', 'D', 'C']));
  }
  assert.equal(deck.filter((x) => x.rank === 'JOKER').length, 2);
});

test('newGame distribue 3 cartes, pose le terrain à 0 et garde le reste en pioche', () => {
  for (let n = 2; n <= 8; n++) {
    const ids = Array.from({ length: n }, (_, i) => `P${i}`);
    const g = newGame({ playerIds: ids, rng: mulberry32(n) });
    assert.equal(g.total, 0);
    assert.equal(g.status, 'playing');
    assert.ok(g.players.every((p) => p.hand.length === 3));
    assert.equal(g.drawPile.length, 42 - 3 * n);
    assert.equal(g.discardPile.length, 0);
    assertInvariants(g);
  }
});

test('newGame refuse 1 ou 9 joueurs, les doublons et un premier joueur inconnu', () => {
  throwsCode(() => newGame({ playerIds: ['A'] }), 'INVALID_PLAYER_COUNT');
  throwsCode(() => newGame({ playerIds: Array.from({ length: 9 }, (_, i) => `P${i}`) }), 'INVALID_PLAYER_COUNT');
  throwsCode(() => newGame({ playerIds: ['A', 'A'] }), 'DUPLICATE_PLAYER');
  throwsCode(() => newGame({ playerIds: ['A', 'B'], firstPlayerId: 'Z' }), 'UNKNOWN_PLAYER');
});

test('premier joueur : tiré au sort au premier tour, imposé ensuite (le vainqueur précédent)', () => {
  const ids = ['A', 'B', 'C', 'D'];
  assert.equal(newGame({ playerIds: ids, firstPlayerId: 'C' }).currentIndex, 2);
  const seen = new Set<number>();
  for (let seed = 0; seed < 200; seed++) seen.add(newGame({ playerIds: ids, rng: mulberry32(seed) }).currentIndex);
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3]);
});

test('shuffle conserve les éléments et ne modifie pas l\'entrée', () => {
  const src = createDeck();
  const copy = src.slice();
  const out = shuffle(src, mulberry32(1));
  assert.deepEqual(src, copy);
  assert.deepEqual(out.map((x) => x.id).sort(), copy.map((x) => x.id).sort());
});

// ---------- effets des cartes ----------
test('T1 : terrain 0, un 8 -> terrain 8, le joueur pioche et le tour passe', () => {
  const s = st({ players: [['A', ['8S', '9H', 'JK1']], THREE('B')], draw: ['2D', '3D'] });
  const { state } = playCard(s, 'A', { cardId: '8S' }, mulberry32(1));
  assert.equal(state.total, 8);
  assert.equal(state.players[0].hand.length, 3);
  assert.ok(state.players[0].hand.some((x) => x.id === '3D')); // dessus de la pioche = fin du tableau
  assert.equal(state.currentIndex, 1);
  assert.equal(state.turn, 2);
});

test('l\'As vaut exactement +1', () => {
  assert.equal(computeNewTotal(48, c('1S')), 49);
  assert.equal(computeNewTotal(0, c('1H')), 1);
});

test('T2 : terrain 45, un 4 -> 49, le joueur reste en lice', () => {
  const s = st({ total: 45, players: [['A', ['4S', '9H', '9D']], THREE('B')], draw: ['2D'] });
  const { state } = playCard(s, 'A', { cardId: '4S' });
  assert.equal(state.total, 49);
  assert.equal(state.players[0].status, 'active');
});

test('T3 : terrain 45, un 5 -> élimination, terrain inchangé, main défaussée, pas de pioche', () => {
  const s = st({
    total: 45,
    players: [['A', ['5S', '1H', '2D']], THREE('B'), THREE('C')],
    draw: ['7D', '8D'],
  });
  const { state, events } = playCard(s, 'A', { cardId: '5S' });
  assert.equal(state.total, 45);
  assert.equal(state.players[0].status, 'eliminated');
  assert.equal(state.players[0].hand.length, 0);
  assert.deepEqual(state.discardPile.map((x) => x.id).sort(), ['1H', '2D', '5S']);
  assert.equal(state.drawPile.length, 2);
  assert.equal(state.status, 'playing');
  assert.equal(state.currentIndex, 1);
  const elim = events.find((e) => e.type === 'player_eliminated');
  assert.deepEqual(elim, { type: 'player_eliminated', playerId: 'A', reason: 'over49', attemptedTotal: 50 });
});

test('T4 : le 10 retire 10 avec un plancher à 0', () => {
  assert.equal(computeNewTotal(5, c('10S')), 0);
  assert.equal(computeNewTotal(10, c('10S')), 0);
  assert.equal(computeNewTotal(9, c('10D')), 0);
  assert.equal(computeNewTotal(30, c('10H')), 20);
  assert.equal(computeNewTotal(0, c('10C')), 0);
});

test('T5 : le 9 ne change rien', () => {
  assert.equal(computeNewTotal(30, c('9S')), 30);
  assert.equal(computeNewTotal(0, c('9H')), 0);
  assert.equal(computeNewTotal(49, c('9D')), 49);
});

test('cartes 1 à 8 : ajoutent leur valeur', () => {
  for (let r = 1; r <= 8; r++) assert.equal(computeNewTotal(20, c(`${r}S`)), 20 + r);
});

test('T6 : Joker, entier de 0 à 49 accepté ; 50, -1, décimal et absence refusés sans rien modifier', () => {
  assert.equal(computeNewTotal(20, c('JK1'), 49), 49);
  assert.equal(computeNewTotal(20, c('JK1'), 0), 0);
  assert.equal(computeNewTotal(20, c('JK2'), 35), 35);
  for (const bad of [50, -1, 20.5, Number.NaN, undefined]) {
    throwsCode(() => computeNewTotal(20, c('JK1'), bad as number), 'INVALID_JOKER_VALUE');
  }
  const s = st({ total: 20, players: [['A', ['JK1', '2S', '3S']], THREE('B')] });
  const snapshot = JSON.stringify(s);
  throwsCode(() => playCard(s, 'A', { cardId: 'JK1', jokerValue: 50 }), 'INVALID_JOKER_VALUE');
  throwsCode(() => playCard(s, 'A', { cardId: 'JK1' }), 'INVALID_JOKER_VALUE');
  assert.equal(JSON.stringify(s), snapshot);
});

test('le Joker fixe le terrain, même vers le bas', () => {
  const s = st({ total: 47, players: [['A', ['JK1', '2S', '3S']], THREE('B')], draw: ['4D'] });
  const { state } = playCard(s, 'A', { cardId: 'JK1', jokerValue: 3 });
  assert.equal(state.total, 3);
});

// ---------- pioche ----------
test('T7 : pioche vide -> la défausse est mélangée en nouvelle pioche', () => {
  const s = st({
    players: [['A', ['9H', '2S', '3S']], THREE('B')],
    draw: [],
    discard: ['1S', '2D', '3D'],
  });
  const { state, events } = playCard(s, 'A', { cardId: '9H' }, mulberry32(5));
  assert.equal(state.players[0].hand.length, 3);
  assert.equal(state.drawPile.length, 3); // 4 cartes remélangées - 1 piochée
  assert.equal(state.discardPile.length, 0);
  assert.ok(events.some((e) => e.type === 'pile_reshuffled' && e.size === 4));
});

test('T8 : pioche et défausse vides avant le coup -> la carte jouée est remélangée et peut être repiochée', () => {
  // La carte posée va d'abord à la défausse : la défausse n'est donc jamais vide au moment de piocher.
  const s = st({ players: [['A', ['9H', '9D', '9C']], THREE('B')], draw: [], discard: [] });
  const { state, events } = playCard(s, 'A', { cardId: '9H' });
  assert.equal(state.players[0].hand.length, 3);
  assert.ok(state.players[0].hand.some((x) => x.id === '9H'));
  assert.ok(events.some((e) => e.type === 'pile_reshuffled' && e.size === 1));
});

// ---------- fin de partie ----------
test('T9 : à 2 joueurs, celui qui dépasse 49 perd et l\'autre gagne', () => {
  const s = st({ total: 48, players: [['A', ['5S', '1H', '2D']], THREE('B')] });
  const { state, events } = playCard(s, 'A', { cardId: '5S' });
  assert.equal(state.status, 'finished');
  assert.equal(state.winnerId, 'B');
  assert.deepEqual(events.at(-1), { type: 'game_over', winnerId: 'B' });
  throwsCode(() => playCard(state, 'B', { cardId: '1S' }), 'GAME_NOT_PLAYING');
});

test('le tour saute les joueurs éliminés (sens anti-horaire = index croissant)', () => {
  let s = st({
    total: 48,
    current: 1,
    players: [
      ['A', ['9S', '9H', '9D']],
      ['B', ['5S', '2H', '3H']],
      ['C', ['9C', '1D', '2D']],
    ],
    draw: ['1S', '1H', '1C', '2C', '3C', '4C'],
  });
  s = playCard(s, 'B', { cardId: '5S' }).state; // B éliminé, le terrain reste à 48
  assert.equal(s.total, 48);
  assert.equal(s.currentIndex, 2);
  s = playCard(s, 'C', { cardId: '9C' }).state;
  assert.equal(s.currentIndex, 0);
  s = playCard(s, 'A', { cardId: '9S' }).state;
  assert.equal(s.currentIndex, 2); // B est sauté
});

test('T10 : un joueur qui n\'a que des cartes perdantes est éliminé quoi qu\'il joue', () => {
  const s = st({ total: 49, players: [['A', ['1S', '2S', '3S']], THREE('B'), THREE('C')] });
  for (const id of ['1S', '2S', '3S']) {
    const { state } = playCard(s, 'A', { cardId: id });
    assert.equal(state.players[0].status, 'eliminated');
    assert.equal(state.total, 49);
  }
});

// ---------- erreurs ----------
test('T13 : coup hors tour refusé', () => {
  const s = st({ players: [THREE('A'), THREE('B')] });
  throwsCode(() => playCard(s, 'B', { cardId: '1S' }), 'NOT_YOUR_TURN');
});

test('T14 : carte absente de la main refusée', () => {
  const s = st({ players: [THREE('A'), THREE('B')] });
  throwsCode(() => playCard(s, 'A', { cardId: '8D' }), 'CARD_NOT_IN_HAND');
});

test('playCard ne modifie jamais l\'état d\'entrée', () => {
  const s = st({ players: [['A', ['8S', '9H', 'JK1']], THREE('B')], draw: ['2D', '3D'] });
  const snapshot = JSON.stringify(s);
  playCard(s, 'A', { cardId: '8S' });
  assert.equal(JSON.stringify(s), snapshot);
});

// ---------- C9 / C10 : jeu automatique et forfait ----------
test('C9 autoMove : préfère une carte non-Joker qui ne fait pas dépasser 49', () => {
  const s = st({ total: 45, players: [['A', ['5S', '3S', 'JK1']], THREE('B')] });
  assert.deepEqual(autoMove(s, mulberry32(1)), { cardId: '3S' });
  const s2 = st({ total: 45, players: [['A', ['9H', '10D', 'JK1']], THREE('B')] });
  for (let seed = 0; seed < 20; seed++) {
    const m = autoMove(s2, mulberry32(seed));
    assert.ok(m.cardId === '9H' || m.cardId === '10D');
  }
});

test('C9 autoMove : sinon le Joker avec le total courant comme valeur', () => {
  const s = st({ total: 45, players: [['A', ['5S', '6S', 'JK2']], THREE('B')] });
  assert.deepEqual(autoMove(s), { cardId: 'JK2', jokerValue: 45 });
});

test('C9 autoMove : sinon une carte au hasard, qui élimine', () => {
  const s = st({ total: 45, players: [['A', ['5S', '6S', '7S']], THREE('B'), THREE('C')] });
  const m = autoMove(s, mulberry32(3));
  assert.equal(playCard(s, 'A', m).state.players[0].status, 'eliminated');
});

test('C10 forfait du joueur courant : sa main est défaussée et le tour passe', () => {
  const s = st({ players: [THREE('A'), THREE('B'), THREE('C')] });
  const { state } = forfeitPlayer(s, 'A', 'timeout');
  assert.equal(state.players[0].status, 'forfeit');
  assert.equal(state.discardPile.length, 3);
  assert.equal(state.currentIndex, 1);
  assert.equal(state.status, 'playing');
});

test('C10 forfait d\'un autre joueur : le joueur courant ne change pas', () => {
  const s = st({ players: [THREE('A'), THREE('B'), THREE('C')], current: 1 });
  const { state } = forfeitPlayer(s, 'C', 'disconnect');
  assert.equal(state.currentIndex, 1);
});

test('C10 forfait du dernier adversaire : le joueur restant gagne', () => {
  const s = st({ players: [THREE('A'), THREE('B')] });
  const { state } = forfeitPlayer(s, 'B', 'disconnect');
  assert.equal(state.status, 'finished');
  assert.equal(state.winnerId, 'A');
  throwsCode(() => forfeitPlayer(state, 'A', 'timeout'), 'GAME_NOT_PLAYING');
});

test('forfait : joueur inconnu ou déjà éliminé refusé', () => {
  const s = st({ players: [THREE('A'), THREE('B'), THREE('C')] });
  throwsCode(() => forfeitPlayer(s, 'Z', 'timeout'), 'UNKNOWN_PLAYER');
  const { state } = forfeitPlayer(s, 'C', 'timeout');
  throwsCode(() => forfeitPlayer(state, 'C', 'timeout'), 'PLAYER_NOT_ACTIVE');
});

// ---------- parties complètes ----------
test('500 parties au hasard (2 à 8 joueurs) respectent tous les invariants', () => {
  const rng = mulberry32(49);
  for (let g = 0; g < 500; g++) {
    const n = 2 + (g % 7);
    let s = newGame({ playerIds: Array.from({ length: n }, (_, i) => `P${i}`), rng });
    let guard = 0;
    while (s.status === 'playing' && guard++ < 2000) {
      assertInvariants(s);
      const p = s.players[s.currentIndex];
      const card = p.hand[Math.floor(rng() * p.hand.length)];
      s = playCard(s, p.id, { cardId: card.id, jokerValue: Math.floor(rng() * 50) }, rng).state;
    }
    assert.equal(s.status, 'finished', `partie ${g} non terminée`);
    assertInvariants(s);
  }
});

test('RULES reflète les règles validées', () => {
  assert.equal(RULES.MAX_PLAYERS, 8);
  assert.equal(RULES.HAND_SIZE, 3);
  assert.equal(RULES.MAX_TOTAL, 49);
  assert.equal(RULES.DECK_SIZE, 42);
});
