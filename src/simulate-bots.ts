import { chooseBotMove } from './bots.js';
import { mulberry32, newGame, playCard } from './engine.js';
import type { BotLevel } from './serveur/protocole.js';

/** Fait jouer des bots entre eux (sièges tournants) et mesure le taux de victoire de chaque niveau. */
function playOne(levels: BotLevel[], rng: () => number): number {
  let s = newGame({ playerIds: levels.map((_, i) => `B${i}`), rng });
  let moves = 0;
  while (s.status === 'playing' && moves++ < 5000) {
    const seat = s.currentIndex;
    const p = s.players[seat];
    const opponents = s.players.filter((x) => x.status === 'active').length - 1;
    const move = chooseBotMove({ total: s.total, hand: p.hand, opponents }, levels[seat], rng);
    s = playCard(s, p.id, move, rng).state;
  }
  return s.players.findIndex((p) => p.id === s.winnerId);
}

const games = Number(process.argv[2] ?? 6000);
const rng = mulberry32(Number(process.argv[3] ?? 49));
const setups: { label: string; seats: BotLevel[] }[] = [
  { label: 'Duel facile / difficile', seats: ['easy', 'hard'] },
  { label: 'Duel normal / difficile', seats: ['normal', 'hard'] },
  { label: 'Duel facile / normal', seats: ['easy', 'normal'] },
  { label: 'Table à 3 : facile / normal / difficile', seats: ['easy', 'normal', 'hard'] },
  { label: 'Table à 6 : 2 facile / 2 normal / 2 difficile', seats: ['easy', 'normal', 'hard', 'easy', 'normal', 'hard'] },
];

console.log(`Simulation de bots : ${games} parties par configuration (sièges tournants)\n`);
for (const { label, seats } of setups) {
  const wins: Record<string, number> = {};
  const seatsCount: Record<string, number> = {};
  seats.forEach((l) => (seatsCount[l] = (seatsCount[l] ?? 0) + 1));
  for (let g = 0; g < games; g++) {
    const rotated = seats.map((_, i) => seats[(i + g) % seats.length]); // le premier joueur tiré au sort fait le reste
    const w = playOne(rotated, rng);
    if (w >= 0) wins[rotated[w]] = (wins[rotated[w]] ?? 0) + 1;
  }
  const line = Object.keys(seatsCount)
    .map((l) => `${l} ${(((wins[l] ?? 0) / games) * 100).toFixed(1)} % (part égale : ${((seatsCount[l] / seats.length) * 100).toFixed(1)} %)`)
    .join(' · ');
  console.log(`${label.padEnd(50)} ${line}`);
}
