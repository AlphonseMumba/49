import { RULES, autoMove, computeNewTotal, mulberry32, newGame, playCard } from './engine.js';
import { assertInvariants } from './invariants.js';
import type { GameState, Move, Rng } from './types.js';

type Policy = (s: GameState, rng: Rng) => Move;

const random: Policy = (s, rng) => {
  const hand = s.players[s.currentIndex].hand;
  const card = hand[Math.floor(rng() * hand.length)];
  return card.rank === 'JOKER' ? { cardId: card.id, jokerValue: Math.floor(rng() * 50) } : { cardId: card.id };
};

/** Règle C9 : joue prudemment. */
const cautious: Policy = (s, rng) => autoMove(s, rng);

/** Joue un Joker à 49 dès qu'il en a un, sinon la carte sûre qui monte le plus haut. */
const aggressive: Policy = (s, rng) => {
  const hand = s.players[s.currentIndex].hand;
  const joker = hand.find((c) => c.rank === 'JOKER');
  if (joker) return { cardId: joker.id, jokerValue: RULES.MAX_TOTAL };
  const safe = hand.filter((c) => computeNewTotal(s.total, c) <= RULES.MAX_TOTAL);
  if (safe.length > 0) {
    const best = safe.reduce((a, b) => (computeNewTotal(s.total, b) > computeNewTotal(s.total, a) ? b : a));
    return { cardId: best.id };
  }
  return random(s, rng);
};

const POLICIES: Record<string, Policy> = { random, cautious, aggressive };
const CAP = 5000; // plafond de sécurité en nombre de coups

interface Stat {
  games: number;
  capped: number;
  totalMoves: number;
  maxMoves: number;
  starterWins: number;
  reshuffles: number;
}

function runGame(n: number, policyFor: (seat: number) => Policy, rng: Rng) {
  let s = newGame({ playerIds: Array.from({ length: n }, (_, i) => `P${i}`), rng });
  const start = s.currentIndex;
  let moves = 0;
  let reshuffles = 0;
  while (s.status === 'playing' && moves < CAP) {
    assertInvariants(s);
    const seat = s.currentIndex;
    const result = playCard(s, s.players[seat].id, policyFor(seat)(s, rng), rng);
    reshuffles += result.events.filter((e) => e.type === 'pile_reshuffled').length;
    s = result.state;
    moves++;
  }
  const finished = s.status === 'finished';
  if (finished) assertInvariants(s);
  const winnerIdx = finished ? s.players.findIndex((p) => p.id === s.winnerId) : -1;
  return { finished, moves, reshuffles, starterWon: finished && winnerIdx === start };
}

const gamesPerCombo = Number(process.argv[2] ?? 5000);
const seed = Number(process.argv[3] ?? 49);
const rng = mulberry32(seed);
const names = [...Object.keys(POLICIES), 'mixte'];

console.log(`Simulation : ${gamesPerCombo} parties par combinaison, graine ${seed}, plafond ${CAP} coups\n`);
console.log('Joueurs | Politique  | Parties | Coups moy. | Coups max | Plafonnées | Remélanges/partie | Victoire du 1er joueur (théorique)');
console.log('--------|------------|---------|------------|-----------|------------|-------------------|-----------------------------------');

let totalGames = 0;
let totalCapped = 0;
const t0 = Date.now();
for (let n = RULES.MIN_PLAYERS; n <= RULES.MAX_PLAYERS; n++) {
  for (const name of names) {
    const stat: Stat = { games: 0, capped: 0, totalMoves: 0, maxMoves: 0, starterWins: 0, reshuffles: 0 };
    for (let g = 0; g < gamesPerCombo; g++) {
      let policyFor: (seat: number) => Policy;
      if (name === 'mixte') {
        const keys = Object.keys(POLICIES);
        const seats = Array.from({ length: n }, () => POLICIES[keys[Math.floor(rng() * keys.length)]]);
        policyFor = (seat) => seats[seat];
      } else {
        policyFor = () => POLICIES[name];
      }
      const r = runGame(n, policyFor, rng);
      stat.games++;
      stat.totalMoves += r.moves;
      stat.maxMoves = Math.max(stat.maxMoves, r.moves);
      stat.reshuffles += r.reshuffles;
      if (!r.finished) stat.capped++;
      if (r.starterWon) stat.starterWins++;
    }
    totalGames += stat.games;
    totalCapped += stat.capped;
    const pct = (x: number) => `${(x * 100).toFixed(1)} %`;
    console.log(
      [
        String(n).padStart(7),
        name.padEnd(10),
        String(stat.games).padStart(7),
        (stat.totalMoves / stat.games).toFixed(1).padStart(10),
        String(stat.maxMoves).padStart(9),
        String(stat.capped).padStart(10),
        (stat.reshuffles / stat.games).toFixed(2).padStart(17),
        `${pct(stat.starterWins / stat.games)} (${pct(1 / n)})`,
      ].join(' | '),
    );
  }
}
console.log(`\n${totalGames} parties jouées en ${((Date.now() - t0) / 1000).toFixed(1)} s, ${totalCapped} plafonnées, invariants vérifiés à chaque coup.`);
if (totalCapped > 0) process.exitCode = 1;
