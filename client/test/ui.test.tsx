// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { gameStore } from '../src/game';
import type { Card, GameView, TableView } from '../src/net/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const card = (id: string): Card =>
  id.startsWith('JK') ? { id, rank: 'JOKER', suit: null } : { id, rank: Number(id.slice(0, -1)) as Card['rank'], suit: id.slice(-1) as Card['suit'] };

const ME = { playerId: 'me', name: 'Mael', token: 't' };
const table = (over: Partial<TableView> = {}): TableView => ({
  code: 'K7M2QX',
  hostId: 'me',
  maxPlayers: 4,
  status: 'waiting',
  members: [
    { playerId: 'me', name: 'Mael', connected: true, wins: 2, isHost: true },
    { playerId: 'p2', name: 'Queen_Zola', connected: true, wins: 0, isHost: false },
  ],
  ...over,
});
const game = (over: Partial<GameView> = {}): GameView => ({
  status: 'playing',
  total: 46,
  turn: 7,
  currentPlayerId: 'me',
  deadline: Date.now() + 12_000,
  serverTime: Date.now(),
  direction: 'anticlockwise',
  players: [
    { playerId: 'me', name: 'Mael', status: 'active', handCount: 3, connected: true },
    { playerId: 'p2', name: 'Queen_Zola', status: 'active', handCount: 3, connected: true },
    { playerId: 'p3', name: 'Ndombe_49', status: 'active', handCount: 3, connected: false },
    { playerId: 'p4', name: 'Baron_K', status: 'eliminated', handCount: 0, connected: true },
  ],
  hand: [card('4C'), card('10S'), card('JK1')],
  drawCount: 28,
  discardCount: 6,
  lastPlayed: card('1S'),
  winnerId: null,
  ...over,
});

let root: Root;
let host: HTMLElement;

const mount = () => act(() => root.render(<App />));
const text = () => host.textContent ?? '';
const click = (el: Element | null | undefined) =>
  act(async () => {
    (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
const buttonByText = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t));
const buttonByLabel = (l: string) => host.querySelector(`button[aria-label="${l}"]`);
const cardButton = (label: string) => host.querySelector(`button[aria-label^="${label}"]`);

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  gameStore.setState({ session: null, table: null, game: null, toast: null, feed: [], eliminations: [], crash: null, gameOver: null, connection: 'connected', names: {}, pendingCode: null, reshuffleKey: 0 });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('écrans', () => {
  it('accueil : pseudo et bouton Commencer en invité, aucun chiffre fictif', async () => {
    await mount();
    expect(text()).toContain("L'art du calcul et du bluff");
    expect(text()).toContain('Commencer en invité');
    expect(text()).toContain('2 à 8 joueurs');
    expect(text()).toContain('© 2026 Jeu 49');
    expect(text()).not.toMatch(/2,840|128,490|Mukendi|1998|2025/);
  });

  it('accueil : le lien d\'invitation affiche le code de la table', async () => {
    gameStore.setState({ pendingCode: 'K7M2QX' });
    await mount();
    expect(text()).toContain('K7M2QX');
  });

  it('salon : créer (2 à 8) et rejoindre', async () => {
    const createTable = vi.fn().mockResolvedValue(true);
    gameStore.setState({ session: ME, createTable });
    await mount();
    expect(text()).toContain('Bienvenue, Mael');
    await click(buttonByLabel('Un joueur de plus'));
    await click(buttonByLabel('Un joueur de plus'));
    await click(buttonByText('Créer la table'));
    expect(createTable).toHaveBeenCalledWith(6);
    const out = host.querySelector('output')!;
    expect(out.textContent).toBe('6');
  });

  it('salle d\'attente : code, joueurs, hôte peut lancer', async () => {
    const startGame = vi.fn().mockResolvedValue(true);
    gameStore.setState({ session: ME, table: table(), startGame });
    await mount();
    expect(text()).toContain('K7M2QX');
    expect(text()).toContain('Queen_Zola');
    expect(text()).toContain('2 à 4 joueurs');
    await click(buttonByText('Lancer la partie'));
    expect(startGame).toHaveBeenCalled();
  });

  it('salle d\'attente : un invité attend l\'hôte, l\'hôte seul ne peut pas lancer', async () => {
    gameStore.setState({ session: { ...ME, playerId: 'p2' }, table: table() });
    await mount();
    expect(text()).toContain("En attente du lancement par l'hôte");
    expect(buttonByText('Lancer la partie')).toBeUndefined();
    await act(async () => {
      gameStore.setState({ session: ME, table: table({ members: [{ playerId: 'me', name: 'Mael', connected: true, wins: 0, isHost: true }] }) });
    });
    expect(buttonByText("En attente d'un autre joueur")?.hasAttribute('disabled')).toBe(true);
  });

  it('bandeau de reconnexion', async () => {
    gameStore.setState({ session: ME, connection: 'reconnecting' });
    await mount();
    expect(text()).toContain('Connexion perdue');
  });

  it('message d\'erreur', async () => {
    gameStore.setState({ session: ME, toast: { id: 1, text: 'Aucune table ne porte ce code.', tone: 'error' } });
    await mount();
    expect(text()).toContain('Aucune table ne porte ce code.');
  });
});

describe('table de jeu', () => {
  const setup = (g: Partial<GameView> = {}, session = ME) =>
    gameStore.setState({ session, table: table({ status: 'playing' }), game: game(g), names: { me: 'Mael', p2: 'Queen_Zola', p3: 'Ndombe_49', p4: 'Baron_K' } });

  it('à mon tour : compteur, adversaires dans l\'ordre, main, crash signalé', async () => {
    setup();
    await mount();
    expect(text()).toContain('À votre tour');
    expect(host.querySelector('[aria-label="Total du terrain : 46 sur 49"]')).not.toBeNull();
    expect(text()).toContain('Pioche : 28');
    expect(text()).toContain('Défausse : 6');
    expect(text()).toContain('Anti-horaire');
    expect(text()).toContain('Victoires : 2');
    // Ordre de jeu après moi : Queen_Zola, Ndombe_49, Baron_K
    const order = [...host.querySelectorAll('section[aria-label^="Adversaires"] li')].map((li) => li.textContent ?? '');
    expect(order[0]).toContain('Queen_Zola');
    expect(order[1]).toContain('Ndombe_49');
    expect(order[1]).toContain('Hors ligne');
    expect(order[2]).toContain('Éliminé');
    // 4 de trèfle : 46 + 4 = 50 -> crash ; 10 : 46 - 10 = 36
    expect(text()).toContain('46 + 4 = 50');
    expect(text()).toContain('CRASH (50)');
    expect(text()).toContain('46 − 10 = 36');
    expect(text()).toContain('Votre main (3/3)');
  });

  it('sélectionner une carte sûre puis jouer envoie le coup', async () => {
    const playCard = vi.fn().mockResolvedValue(true);
    setup();
    gameStore.setState({ playCard });
    await mount();
    await click(cardButton('10 de pique'));
    expect(text()).toContain('Le compteur passera de 46 à 36');
    await click(buttonByText('Jouer cette carte et piocher'));
    expect(playCard).toHaveBeenCalledWith(expect.objectContaining({ id: '10S' }), undefined);
  });

  it('une carte qui fait crasher demande une confirmation explicite', async () => {
    setup();
    await mount();
    await click(cardButton('4 de trèfle'));
    expect(text()).toContain('Le compteur passera de 46 à 50');
    expect(buttonByText('Jouer quand même : vous serez éliminé')).toBeDefined();
  });

  it('Joker : fenêtre 0 à 49, aperçu, confirmation avec la valeur choisie', async () => {
    const playCard = vi.fn().mockResolvedValue(true);
    setup();
    gameStore.setState({ playCard });
    await mount();
    await click(cardButton('Joker'));
    await click(buttonByText('Choisir la valeur du Joker'));
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    const slider = dialog.querySelector('input[type="range"]') as HTMLInputElement;
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('49');
    expect(dialog.textContent).toContain('Le compteur passera de 46 à 46');
    await click([...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Remise à zéro')));
    expect(dialog.textContent).toContain('Le compteur passera de 46 à 0');
    await click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Confirmer'));
    expect(playCard).toHaveBeenCalledWith(expect.objectContaining({ id: 'JK1' }), 0);
  });

  it('ce n\'est pas mon tour : main grisée et non cliquable', async () => {
    setup({ currentPlayerId: 'p2' });
    await mount();
    expect(text()).toContain('Au tour de Queen_Zola');
    expect(text()).toContain('En attente de Queen_Zola');
    expect(host.querySelectorAll('section[aria-label="Votre main"] button')).toHaveLength(0);
  });

  it('éliminé : spectateur sans main', async () => {
    setup(
      { currentPlayerId: 'p2', hand: [], players: game().players.map((p) => (p.playerId === 'me' ? { ...p, status: 'eliminated' as const, handCount: 0 } : p)) },
    );
    await mount();
    expect(text()).toContain('Vous êtes éliminé');
    expect(text()).toContain('spectateur');
  });

  it('fin de partie : victoire, classement du dernier éliminé au premier, relance par l\'hôte', async () => {
    const startGame = vi.fn().mockResolvedValue(true);
    setup({ status: 'finished', currentPlayerId: null, deadline: null, winnerId: 'me' });
    gameStore.setState({
      startGame,
      gameOver: { winnerId: 'me', wins: { me: 3 } },
      eliminations: [
        { playerId: 'p4', turn: 2, reason: 'over49', attempted: 52 },
        { playerId: 'p3', turn: 3, reason: 'disconnect' },
        { playerId: 'p2', turn: 5, reason: 'timeout' },
      ],
    });
    await mount();
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Victoire !');
    const rows = [...dialog.querySelectorAll('ol li')].map((li) => li.textContent ?? '');
    expect(rows[1]).toContain('Queen_Zola'); // éliminée en dernier = 2e
    expect(rows[2]).toContain('Ndombe_49');
    expect(rows[3]).toContain('Baron_K');
    expect(rows[3]).toContain('(52)');
    await click(buttonByText('Nouvelle partie'));
    expect(startGame).toHaveBeenCalled();
  });

  it('fin de partie : un invité attend l\'hôte', async () => {
    setup({ status: 'finished', currentPlayerId: null, deadline: null, winnerId: 'p2' }, { ...ME, playerId: 'p3' });
    gameStore.setState({ gameOver: { winnerId: 'p2', wins: { p2: 1 } } });
    await mount();
    expect(text()).toContain('Queen_Zola gagne');
    expect(text()).toContain("En attente de l'hôte");
    expect(buttonByText('Nouvelle partie')).toBeUndefined();
  });

  it('crash : alerte plein écran avec le nom du joueur', async () => {
    setup();
    gameStore.setState({ crash: { key: 1, playerId: 'p4', attempted: 52 } });
    await mount();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Baron_K atteint 52');
  });
});
