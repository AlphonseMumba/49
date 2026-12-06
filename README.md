# Jeu 49 — moteur, bots, serveur temps réel et front

Jeu de cartes de 2 à 8 joueurs (42 cartes, total commun à ne jamais faire dépasser 49).
Ce dépôt contient : le moteur de règles, les bots, le serveur Express + Socket.io et le front React / Vite / Tailwind (thème Royal Noir Mystique).
Accès par simple pseudo, sans compte. Les comptes, l'historique et la page admin sont l'étape suivante.

# lien du site
https://four9-iy5s.onrender.com/


## Démarrage

```bash
npm install
npm run install:client      # une fois
npm run start:prod          # compile le front puis lance le serveur : http://localhost:3000
```

- `npm start` lance seulement le serveur. Si le front n'est pas compilé, `/` affiche une page d'aide au lieu de « Cannot GET / ».
- `/debug` : page de test brute (deux onglets = deux joueurs). `/health` : nombre de tables et de sessions.
- Développement : `npm start` (port 3000) puis `npm --prefix client run dev` (http://localhost:5173, relaie Socket.io vers le serveur).
- Variables : `PORT` (3000 par défaut), `CORS_ORIGIN` (origines autorisées, séparées par des virgules, utile si le front est hébergé ailleurs).

```bash
npm test                    # 78 tests : moteur, bots, gestionnaire de tables, serveur Socket.io réel
npm run test:client         # 42 tests : logique, store contre un vrai serveur, interface (jsdom)
npm run test:all            # les deux
npm run simulate            # milliers de parties, invariants vérifiés à chaque coup
npm run simulate:bots       # force comparée des trois niveaux de bots
```

## Règles appliquées

- 42 cartes : As à 10 en 4 enseignes (décoratives) + 2 Jokers. 3 cartes en main, terrain à 0, sens anti-horaire (jamais inversé).
- As à 8 : + valeur. 9 : total inchangé. 10 : moins 10, plancher à 0. Joker : le joueur fixe un entier de 0 à 49.
- 49 pile est permis. 50 ou plus élimine : pas de pioche, main défaussée, le terrain garde sa valeur d'avant le coup.
- Pioche vide : la défausse est remélangée. Dernier joueur en lice : vainqueur, +1 victoire à la table, et il commence la partie suivante.
- **Aucun décompte de tour** : on réfléchit autant qu'on veut. Filet de sécurité pour ne jamais bloquer la table : après 3 minutes sans jouer, le joueur reçoit « Êtes-vous toujours là ? » (les autres voient « Semble absent ») ; sans réponse à 5 minutes, il est éliminé. L'hôte peut aussi l'exclure.
- Déconnexion : 60 secondes pour revenir avec le jeton ; pendant ce temps ses tours sont joués automatiquement (coup sûr). Passé le délai : forfait.
- Une partie ne se rejoint pas en cours de route. Seuls les joueurs connectés participent à la partie suivante. Une table sans humain est supprimée.

## Protocole Socket.io

**Connexion.** `io(url, { auth: { name: 'Alpha' } })` pour une nouvelle session, ou `auth: { token }` pour reprendre. Réponse : événement `session` `{ playerId, token, name, resumed, snapshot }`. Le client garde le `token` (c'est lui qui permet la reconnexion). Pseudo : 2 à 16 lettres, chiffres, `_` ou `-`. Refus : `connect_error` avec `INVALID_NAME` ou `INVALID_TOKEN`.

**Actions du client** (accusé `{ ok: true, ... }` ou `{ ok: false, error: { code, message } }`) :

| Événement | Données | Effet |
| --- | --- | --- |
| `create_table` | `{ maxPlayers?, bots?: { count, level } }` | Crée la table (2 à 8 joueurs, 1 à 7 bots), renvoie `{ code }` à 6 caractères |
| `join_table` | `{ code }` | Rejoint la table (majuscules ou minuscules) |
| `leave_table` | rien | Quitte ; en partie, vaut forfait |
| `start_game` | rien | Hôte seulement ; sert aussi à relancer après une partie |
| `play_card` | `{ cardId, jokerValue? }` | Joue une carte (`jokerValue` de 0 à 49 pour un Joker) |
| `add_bot` | `{ level? }` : `easy`, `normal` (défaut), `hard` | Hôte, hors partie |
| `remove_bot` | `{ playerId }` | Hôte, hors partie |
| `kick_player` | `{ playerId }` | Hôte : exclut un humain (en partie : éliminé) |
| `still_here` | rien | Répond à la relance d'inactivité |
| `get_state` | rien | Renvoie `{ snapshot }` |

**Événements du serveur :**

| Événement | Contenu |
| --- | --- |
| `table_updated` | Membres (connexion, victoires, hôte, `isBot`, `botLevel`), statut |
| `game_started` | Vue personnelle de la partie |
| `turn_started` | `{ playerId, turn }` (aucune échéance) |
| `card_played` | `{ playerId, card, jokerValue?, from, to }` (`to` peut dépasser 49 pour animer le crash) |
| `player_eliminated` | `{ playerId, reason: 'over49' \| 'timeout' \| 'disconnect' \| 'kicked', attemptedTotal? }` |
| `pile_reshuffled` | `{ size }` |
| `game_state` | Vue personnelle après chaque coup : total, joueurs (statut, nombre de cartes, `isBot`, `idle`), **sa main**, pioche et défausse en nombre, dernière carte posée |
| `game_over` | `{ winnerId, wins }` |
| `idle_warning` | `{ forfeitInMs }`, au seul joueur absent |
| `kicked` | `{ code }`, au joueur exclu |

Ordre garanti : événements du coup, puis `game_state`, puis `turn_started`. Le serveur n'envoie jamais la pioche ni les mains adverses, et rien n'est envoyé aux bots.

**Codes d'erreur :** `NOT_YOUR_TURN`, `CARD_NOT_IN_HAND`, `INVALID_JOKER_VALUE`, `GAME_NOT_PLAYING`, `INVALID_PAYLOAD`, `INVALID_MAX_PLAYERS`, `INVALID_BOT_LEVEL`, `INVALID_BOT_COUNT`, `NOT_A_BOT`, `CANNOT_KICK_SELF`, `NAME_TAKEN`, `NOT_IN_TABLE`, `ALREADY_IN_TABLE`, `TABLE_NOT_FOUND`, `TABLE_FULL`, `GAME_IN_PROGRESS`, `NOT_HOST`, `NOT_ENOUGH_PLAYERS`, `RATE_LIMITED` (30 messages par 10 s et par connexion), `INTERNAL`.

## Bots (1 à 7 par table)

Un bot joue avec le même moteur et les mêmes règles qu'un humain, après un délai de 0,9 à 2,2 s (0,25 s quand plus aucun humain n'est en lice, pour finir vite). Il ne reçoit qu'une vue réduite (`BotView` : total, sa main, nombre d'adversaires) : **il ne peut voir ni les mains adverses ni la pioche**.

| Niveau | Comportement |
| --- | --- |
| `easy` | Prudent, mais se trompe une fois sur quatre |
| `normal` | Ne se met jamais en danger tant qu'un coup sûr existe, garde 9, 10 et Joker |
| `hard` | Estime les chances de l'adversaire suivant d'avoir une carte sûre et cherche à le piéger (Joker à 49 inclus) |

Force mesurée (`npm run simulate:bots`, 6 000 parties par configuration, sièges tournants) : à 3 joueurs, le difficile gagne 57 %, le normal 36 % et le facile 7 % (part égale : 33 %). En duel, le difficile bat le normal à 64 % et le facile à 85 %.

## Front

Page d'accueil (présentation, règles en 4 étapes, les cartes, boutons harmonisés ; « Créer un compte » et « Se connecter » grisés « Bientôt »), fenêtre « Jouer » (un pseudo suffit ; mode bots : nombre et niveau), salon (partie solo contre des bots, créer une table, rejoindre par code), salle d'attente (code, lien `?table=CODE`, bots à ajouter ou retirer, exclusion, lancement), table de jeu, fin de partie, règles.

Table de jeu : compteur circulaire 0 à 49, adversaires dans l'ordre de jeu (badge BOT, « Semble absent »), pioche, défausse, main de 3 cartes avec la formule de chaque carte, confirmation explicite avant un coup perdant, fenêtre du Joker (0 à 49, aperçu), **halo doré pulsant quand c'est votre tour** (lent, simple cadre fixe si les animations sont réduites ; le titre de l'onglet change et le téléphone vibre brièvement), fenêtre « Êtes-vous toujours là ? », bouton « Exclure » pour l'hôte, alerte plein écran à chaque crash, mode spectateur, bilan avec classement.

Choix : une session par onglet (`sessionStorage`) ; les types du protocole sont importés du serveur ; l'aperçu des coups est testé contre le moteur sur les 42 cartes et les 50 totaux.

## Structure

```
src/engine.ts, types.ts, invariants.ts   moteur de règles
src/bots.ts                              stratégies des bots (BotView limitée)
src/serveur/protocole.ts                 constantes, erreurs, vues
src/serveur/tables.ts                    gestionnaire de tables (sans Socket.io, testable avec une horloge simulée)
src/serveur/server.ts, main.ts           Express + Socket.io, service du front
public/debug.html                        page de test brute
client/src/                              store (zustand), lib, composants, écrans
client/test/                             parité moteur, bout en bout, interface
```

## À savoir avant d'aller plus loin

- **L'état des parties est en mémoire** : un redémarrage ou un deuxième processus perd les tables en cours. Redis viendra avec la phase de durcissement.
- Les cartes sont dessinées en CSS ; les illustrations de l'export Stitch ne sont pas intégrées. Pas de sons, pas de messages rapides.
- Les polices viennent de Google Fonts ; hors connexion, des polices système prennent le relais.
- Pas encore de comptes, d'historique (prochaines étapes).
