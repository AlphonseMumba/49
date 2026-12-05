# Jeu 49 — moteur de règles

Module TypeScript pur (aucune dépendance réseau ni base de données) qui applique les règles du Jeu 49 version 3.0 : 42 cartes, 2 à 8 joueurs, total de 0 à 49, élimination au-dessus de 49.
C'est l'étape 2 du plan du rapport. Le serveur Socket.io (étape 3) n'a qu'à appeler ces fonctions.

## Commandes

```bash
npm install
npm test            # 31 tests (cas T1 à T14 du rapport, forfait, jeu automatique, parties complètes)
npm run simulate    # simule des milliers de parties et vérifie les invariants à chaque coup
npm run typecheck
```

`npm run simulate -- 10000 7` : 10 000 parties par combinaison, graine 7.

## API (`src/engine.ts`)

| Fonction | Rôle |
| --- | --- |
| `newGame({ playerIds, firstPlayerId?, rng? })` | Mélange, distribue 3 cartes, terrain à 0. Sans `firstPlayerId` : premier joueur tiré au sort (1re partie). Ensuite : passer le vainqueur précédent |
| `playCard(state, playerId, { cardId, jokerValue? })` | Joue un coup. Retourne `{ state, events }`. L'état d'entrée n'est jamais modifié |
| `autoMove(state)` | Coup du serveur après 20 secondes sans réponse (règle C9) |
| `forfeitPlayer(state, playerId, 'timeout' \| 'disconnect')` | Élimine un joueur absent (règles C9 et C10) |
| `computeNewTotal(total, card, jokerValue?)` | Effet d'une carte, sans élimination |
| `createDeck()`, `shuffle()`, `secureRng`, `mulberry32(seed)` | Paquet, mélange, aléa sûr (serveur) et aléa déterministe (tests) |

Erreurs : `EngineError` avec un `code` (`NOT_YOUR_TURN`, `CARD_NOT_IN_HAND`, `INVALID_JOKER_VALUE`, `GAME_NOT_PLAYING`, `INVALID_PLAYER_COUNT`, `DUPLICATE_PLAYER`, `UNKNOWN_PLAYER`, `PLAYER_NOT_ACTIVE`). Un coup refusé ne modifie rien.

Événements retournés : `card_played` (avec `from` et `to`, même si `to` dépasse 49, pour l'animation du crash), `player_eliminated`, `pile_reshuffled`, `turn_started`, `game_over`.

## Règles encodées

- Le tableau `players` est l'ordre des sièges. Le joueur suivant est l'index + 1, en sautant les éliminés (sens anti-horaire, jamais inversé).
- 1 à 8 : ajoute la valeur. 9 : inchangé. 10 : moins 10, plancher à 0. Joker : entier de 0 à 49.
- Un total de 49 est permis, 50 et plus élimine : le joueur ne pioche pas, sa main va à la défausse, le terrain garde sa valeur d'avant le coup.
- Pioche vide : la défausse est mélangée pour la reformer.
- Le dernier joueur actif gagne. Le compteur de victoires et la relance de partie sont à la charge du serveur.

## Résultats de simulation (140 000 parties, 2 à 8 joueurs, 4 politiques de jeu)

- Aucune partie bloquée : 116 coups au maximum, 0 partie plafonnée.
- Tous les invariants tenus à chaque coup : total entre 0 et 49, 42 cartes conservées, 3 cartes pour chaque joueur actif.
- La pioche est remélangée jusqu'à 1,7 fois par partie à 8 joueurs prudents.
- Le premier joueur gagne de 0 à 3 points de pourcentage de plus que sa part théorique : l'avantage est faible, donc la règle « le vainqueur commence » ne déséquilibre pas le jeu.

## Pour l'étape 3 (serveur)

- Utiliser `secureRng` (par défaut) : un mélange prévisible permettrait de deviner les mains.
- Ne jamais envoyer `drawPile` ni les mains adverses aux clients.
- Le chronomètre de 20 secondes, le compte des délais consécutifs (forfait au deuxième) et le délai de reconnexion de 60 secondes sont à gérer côté serveur ; le moteur fournit `autoMove` et `forfeitPlayer`.
