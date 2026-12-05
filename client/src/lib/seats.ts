/**
 * Adversaires dans l'ordre de jeu, en partant du joueur qui joue juste après moi.
 * Le sens est anti-horaire : le joueur suivant est assis à ma droite.
 */
export function opponentsInPlayOrder<T extends { playerId: string }>(players: T[], myId: string): T[] {
  const me = players.findIndex((p) => p.playerId === myId);
  if (me === -1) return players.slice();
  return [...players.slice(me + 1), ...players.slice(0, me)];
}
