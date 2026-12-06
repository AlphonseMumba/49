// Contrat partagé avec le serveur : une seule source de vérité (types uniquement, effacés à la compilation).
export type { Ack, BotLevel, GameView, ServerErrorCode, Snapshot, TableStatus, TableView } from '../../../src/serveur/protocole';
export type { Card, PlayerStatus, Rank, Suit } from '../../../src/types';
