import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseBotMove, type BotView } from './bots.js';
import { computeNewTotal, createDeck, mulberry32, shuffle } from './engine.js';
import { BOT_LEVELS } from './serveur/protocole.js';
import type { Card } from './types.js';

const card = (id: string): Card =>
  id.startsWith('JK') ? { id, rank: 'JOKER', suit: null } : { id, rank: Number(id.slice(0, -1)) as Card['rank'], suit: id.slice(-1) as Card['suit'] };

function randomView(rng: () => number): BotView {
  return { total: Math.floor(rng() * 50), hand: shuffle(createDeck(), rng).slice(0, 3), opponents: 1 + Math.floor(rng() * 7) };
}
const hasSafe = (v: BotView) => v.hand.some((c) => c.rank === 'JOKER' || computeNewTotal(v.total, c) <= 49);
const newTotal = (v: BotView, m: ReturnType<typeof chooseBotMove>) => computeNewTotal(v.total, v.hand.find((c) => c.id === m.cardId)!, m.jokerValue);

test('chaque niveau joue un coup légal : carte en main, Joker entier de 0 à 49', () => {
  const rng = mulberry32(5);
  for (const level of BOT_LEVELS) {
    for (let i = 0; i < 3000; i++) {
      const v = randomView(rng);
      const m = chooseBotMove(v, level, rng);
      const c = v.hand.find((x) => x.id === m.cardId);
      assert.ok(c, `${level} : carte hors main`);
      if (c.rank === 'JOKER') {
        assert.ok(Number.isInteger(m.jokerValue) && m.jokerValue! >= 0 && m.jokerValue! <= 49);
      }
      assert.doesNotThrow(() => computeNewTotal(v.total, c, m.jokerValue));
    }
  }
});

test('normal et difficile ne se mettent jamais en danger tant qu\'un coup sûr existe', () => {
  const rng = mulberry32(6);
  for (const level of ['normal', 'hard'] as const) {
    let checked = 0;
    for (let i = 0; i < 5000; i++) {
      const v = randomView(rng);
      if (!hasSafe(v)) continue;
      checked++;
      assert.ok(newTotal(v, chooseBotMove(v, level, rng)) <= 49, `${level} s'est éliminé alors qu'un coup sûr existait`);
    }
    assert.ok(checked > 3000);
  }
});

test('facile se trompe de temps en temps, mais pas tout le temps', () => {
  const rng = mulberry32(7);
  let safeStates = 0;
  let mistakes = 0;
  for (let i = 0; i < 6000; i++) {
    const v = randomView(rng);
    if (!hasSafe(v)) continue;
    safeStates++;
    if (newTotal(v, chooseBotMove(v, 'easy', rng)) > 49) mistakes++;
  }
  const rate = mistakes / safeStates;
  assert.ok(rate > 0.01 && rate < 0.35, `taux d'étourderie ${rate}`);
});

test('difficile cherche à mettre l\'adversaire en difficulté : il monte le total au maximum', () => {
  const v: BotView = { total: 40, hand: [card('8S'), card('2C'), card('3D')], opponents: 1 };
  assert.equal(chooseBotMove(v, 'hard', mulberry32(1)).cardId, '8S'); // 40 + 8 = 48
});

test('difficile fixe un Joker à 49 quand c\'est le coup le plus pressant', () => {
  const v: BotView = { total: 20, hand: [card('JK1'), card('9S'), card('10H')], opponents: 2 };
  assert.deepEqual(chooseBotMove(v, 'hard', mulberry32(2)), { cardId: 'JK1', jokerValue: 49 });
});

test('normal garde ses cartes spéciales quand un coup ordinaire est sûr', () => {
  const v: BotView = { total: 10, hand: [card('JK1'), card('9S'), card('4H')], opponents: 1 };
  for (let s = 0; s < 50; s++) assert.equal(chooseBotMove(v, 'normal', mulberry32(s)).cardId, '4H');
});

test('sans coup sûr, tous les niveaux jouent quand même une carte de leur main', () => {
  const v: BotView = { total: 49, hand: [card('1S'), card('2C'), card('3D')], opponents: 1 };
  for (const level of BOT_LEVELS) {
    const m = chooseBotMove(v, level, mulberry32(3));
    assert.ok(v.hand.some((c) => c.id === m.cardId));
  }
});

test('la décision ne modifie pas la vue reçue (main gelée)', () => {
  const v: BotView = Object.freeze({ total: 30, hand: Object.freeze([card('5S'), card('JK2'), card('10D')]), opponents: 3 });
  for (const level of BOT_LEVELS) assert.doesNotThrow(() => chooseBotMove(v, level, mulberry32(9)));
});
