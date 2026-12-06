import type { ServerErrorCode } from '../net/types';

const ERRORS: Record<ServerErrorCode | 'OFFLINE' | 'TIMEOUT', string> = {
  NOT_YOUR_TURN: "Ce n'est pas encore votre tour.",
  CARD_NOT_IN_HAND: "Cette carte n'est plus dans votre main.",
  INVALID_JOKER_VALUE: 'Le Joker doit fixer un nombre entier de 0 à 49.',
  GAME_NOT_PLAYING: "Aucune partie n'est en cours.",
  INVALID_PLAYER_COUNT: 'Il faut entre 2 et 8 joueurs.',
  DUPLICATE_PLAYER: 'Ce joueur est déjà à la table.',
  UNKNOWN_PLAYER: 'Joueur inconnu.',
  PLAYER_NOT_ACTIVE: 'Ce joueur est déjà éliminé.',
  INVALID_NAME: 'Pseudo invalide : 2 à 16 lettres, chiffres, _ ou -.',
  INVALID_TOKEN: 'Votre session a expiré. Choisissez un pseudo pour recommencer.',
  INVALID_PAYLOAD: 'Demande invalide.',
  INVALID_MAX_PLAYERS: 'Le nombre de joueurs doit être compris entre 2 et 8.',
  INVALID_BOT_LEVEL: 'Niveau de bot inconnu.',
  INVALID_BOT_COUNT: 'Il faut de 1 à 7 bots, sans dépasser le nombre de places.',
  NOT_A_BOT: "Ce joueur n'est pas un bot.",
  CANNOT_KICK_SELF: 'Vous ne pouvez pas vous exclure vous-même.',
  NAME_TAKEN: 'Ce pseudo est déjà pris à cette table.',
  NOT_IN_TABLE: "Vous n'êtes à aucune table.",
  ALREADY_IN_TABLE: 'Vous êtes déjà à une table.',
  TABLE_NOT_FOUND: 'Aucune table ne porte ce code.',
  TABLE_FULL: 'Cette table est complète.',
  GAME_IN_PROGRESS: 'Une partie est déjà en cours à cette table.',
  NOT_HOST: "Seul l'hôte de la table peut faire cela.",
  NOT_ENOUGH_PLAYERS: 'Il faut au moins 2 joueurs connectés.',
  RATE_LIMITED: 'Trop de demandes, ralentissez un instant.',
  INTERNAL: 'Erreur du serveur. Réessayez.',
  OFFLINE: 'Vous êtes hors connexion.',
  TIMEOUT: 'Le serveur ne répond pas.',
};

export const errorText = (code: string): string => ERRORS[code as keyof typeof ERRORS] ?? 'Une erreur est survenue.';
