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
const member = (playerId: string, name: string, extra: Partial<TableView['members'][number]> = {}): TableView['members'][number] => ({
  playerId,
  name,
  connected: true,
  wins: 0,
  isHost: false,
  isBot: false,
  botLevel: null,
  ...extra,
});
const table = (over: Partial<TableView> = {}): TableView => ({
  code: 'K7M2QX',
  hostId: 'me',
  maxPlayers: 4,
  status: 'waiting',
  members: [member('me', 'Mael', { wins: 2, isHost: true }), member('p2', 'Queen_Zola')],
  ...over,
});
const player = (playerId: string, name: string, extra: Partial<GameView['players'][number]> = {}): GameView['players'][number] => ({
  playerId,
  name,
  status: 'active',
  handCount: 3,
  connected: true,
  isBot: false,
  idle: false,
  ...extra,
});
const game = (over: Partial<GameView> = {}): GameView => ({
  status: 'playing',
  total: 46,
  turn: 7,
  currentPlayerId: 'me',
  direction: 'anticlockwise',
  players: [
    player('me', 'Mael'),
    player('p2', 'Queen_Zola'),
    player('p3', 'Ndombe_49', { connected: false }),
    player('p4', 'Baron_K', { status: 'eliminated', handCount: 0 }),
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
const set = (state: Parameters<typeof gameStore.setState>[0]) => act(async () => void gameStore.setState(state));

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  gameStore.setState({
    session: null, table: null, game: null, toast: null, feed: [], eliminations: [], crash: null, gameOver: null,
    connection: 'connected', names: {}, pendingCode: null, reshuffleKey: 0, idleWarning: null,
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('page d\'accueil', () => {
  it('présente le jeu, les règles et les cartes avant toute connexion', async () => {
    await mount();
    expect(host.querySelector('h1')?.textContent).toBe('49');
    expect(text()).toContain("L'art du calcul et du bluff");
    expect(text()).toContain('Comment ça marche');
    expect(text()).toContain('Les 42 cartes');
    expect(text()).toContain('Pourquoi on y revient');
    expect(text()).toContain('2 à 8 joueurs');
    expect(text()).toContain('Aucune limite de temps');
    expect(text()).toContain('© 2026 Jeu 49');
    expect(text()).not.toMatch(/2,840|128,490|Mukendi|1998|2025|20 secondes/);
    // Aucun champ de connexion tant qu'on n'a pas cliqué sur Jouer.
    expect(host.querySelector('input')).toBeNull();
    expect(host.querySelectorAll('header nav, main, footer').length).toBe(3);
  });

  it('boutons harmonisés : jeu en invité et bots actifs, comptes annoncés « Bientôt » et désactivés', async () => {
    await mount();
    expect(buttonByText('Commencer en invité')).toBeDefined();
    expect(buttonByText('Jouer contre des bots')).toBeDefined();
    for (const label of ['Créer un compte', 'Se connecter']) {
      const b = [...host.querySelectorAll('button')].find((x) => x.textContent?.startsWith(label))!;
      expect(b.hasAttribute('disabled')).toBe(true);
      expect(b.textContent).toContain('Bientôt');
    }
  });

  it('« Commencer en invité » ouvre la demande de pseudo', async () => {
    await mount();
    await click(buttonByText('Commencer en invité'));
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Jouer en invité');
    expect(dialog.textContent).toContain('sans inscription');
    expect(dialog.querySelector('input#pseudo')).not.toBeNull();
    expect(dialog.textContent).not.toContain('Nombre de bots');
    await click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Annuler'));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it('« Jouer contre des bots » demande aussi le nombre (1 à 7) et le niveau', async () => {
    await mount();
    await click(buttonByText('Jouer contre des bots'));
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Nombre de bots');
    expect(dialog.querySelector('output')!.textContent).toBe('3');
    const plus = dialog.querySelector('button[aria-label="Un bot de plus"]')!;
    for (let i = 0; i < 6; i++) await click(plus);
    expect(dialog.querySelector('output')!.textContent).toBe('7'); // 7 bots + vous = 8
    expect(dialog.querySelectorAll('[role="radio"]')).toHaveLength(3);
    await click([...dialog.querySelectorAll('[role="radio"]')].find((r) => r.textContent?.includes('Difficile')));
    expect([...dialog.querySelectorAll('[role="radio"]')].find((r) => r.textContent?.includes('Difficile'))!.getAttribute('aria-checked')).toBe('true');
  });

  it('un lien d\'invitation affiche le code de la table', async () => {
    gameStore.setState({ pendingCode: 'K7M2QX' });
    await mount();
    expect(text()).toContain('K7M2QX');
  });
});

describe('salon et salle d\'attente', () => {
  it('salon : créer une table (2 à 8), rejoindre, jouer contre des bots', async () => {
    const createTable = vi.fn().mockResolvedValue(true);
    const playSolo = vi.fn().mockResolvedValue(true);
    gameStore.setState({ session: ME, createTable, playSolo });
    await mount();
    expect(text()).toContain('Bienvenue, Mael');
    await click(buttonByText('Lancer la partie'));
    expect(playSolo).toHaveBeenCalledWith(3, 'normal');
    await click(buttonByLabel('Joueurs maximum : un de plus'));
    await click(buttonByLabel('Joueurs maximum : un de plus'));
    await click(buttonByText('Créer la table'));
    expect(createTable).toHaveBeenCalledWith(6);
  });

  it('salle d\'attente : code, joueurs, hôte peut lancer', async () => {
    const startGame = vi.fn().mockResolvedValue(true);
    gameStore.setState({ session: ME, table: table(), startGame });
    await mount();
    expect(text()).toContain('K7M2QX');
    expect(text()).toContain('Queen_Zola');
    expect(text()).toContain('sans limite de temps');
    await click(buttonByText('Lancer la partie'));
    expect(startGame).toHaveBeenCalled();
  });

  it('salle d\'attente : l\'hôte gère les bots et peut exclure un joueur', async () => {
    const addBot = vi.fn().mockResolvedValue(true);
    const removeBot = vi.fn().mockResolvedValue(true);
    const kickPlayer = vi.fn().mockResolvedValue(true);
    gameStore.setState({
      session: ME,
      addBot, removeBot, kickPlayer,
      table: table({ members: [member('me', 'Mael', { isHost: true }), member('p2', 'Queen_Zola'), member('bot-1', 'Sphinx', { isBot: true, botLevel: 'hard' })] }),
    });
    await mount();
    expect(text()).toContain('BOT · Difficile');
    await click([...host.querySelectorAll('[role="radio"]')].find((r) => r.textContent?.includes('Facile')));
    await click(buttonByText('Ajouter un bot'));
    expect(addBot).toHaveBeenCalledWith('easy');
    await click(buttonByLabel('Retirer le bot Sphinx'));
    expect(removeBot).toHaveBeenCalledWith('bot-1');
    await click(buttonByLabel('Exclure Queen_Zola'));
    expect(kickPlayer).toHaveBeenCalledWith('p2');
    expect(buttonByLabel('Exclure Sphinx')).toBeNull(); // on n'exclut pas un bot, on le retire
  });

  it('salle d\'attente : un invité ne voit ni ajout de bot ni exclusion, et attend l\'hôte', async () => {
    gameStore.setState({ session: { ...ME, playerId: 'p2' }, table: table() });
    await mount();
    expect(text()).toContain("En attente du lancement par l'hôte");
    expect(buttonByText('Lancer la partie')).toBeUndefined();
    expect(buttonByText('Ajouter un bot')).toBeUndefined();
    expect(buttonByLabel('Exclure Mael')).toBeNull();
  });

  it('salle d\'attente : l\'hôte seul ne peut pas lancer, mais un bot suffit', async () => {
    gameStore.setState({ session: ME, table: table({ members: [member('me', 'Mael', { isHost: true })] }) });
    await mount();
    expect(buttonByText("En attente d'un autre joueur")?.hasAttribute('disabled')).toBe(true);
    await set({ table: table({ members: [member('me', 'Mael', { isHost: true }), member('bot-1', 'Zola', { isBot: true, botLevel: 'normal' })] }) });
    expect(buttonByText('Lancer la partie')?.hasAttribute('disabled')).toBe(false);
  });

  it('bandeau de reconnexion et message d\'erreur', async () => {
    gameStore.setState({ session: ME, connection: 'reconnecting', toast: { id: 1, text: 'Aucune table ne porte ce code.', tone: 'error' } });
    await mount();
    expect(text()).toContain('Connexion perdue');
    expect(text()).toContain('Aucune table ne porte ce code.');
  });
});

describe('table de jeu', () => {
  const setup = (g: Partial<GameView> = {}, session = ME, tableOver: Partial<TableView> = {}) =>
    gameStore.setState({
      session,
      table: table({ status: 'playing', ...tableOver }),
      game: game(g),
      names: { me: 'Mael', p2: 'Queen_Zola', p3: 'Ndombe_49', p4: 'Baron_K' },
    });

  it('à mon tour : compteur, adversaires dans l\'ordre, main, crash signalé, aucun décompte', async () => {
    setup();
    await mount();
    expect(text()).toContain('À votre tour');
    expect(host.querySelector('[aria-label="Total du terrain : 46 sur 49"]')).not.toBeNull();
    expect(text()).toContain('Pioche : 28');
    expect(text()).toContain('Défausse : 6');
    expect(text()).toContain('Anti-horaire');
    expect(text()).toContain('Victoires : 2');
    expect(host.querySelector('[aria-label$="secondes restantes"]')).toBeNull();
    expect(text()).not.toMatch(/\d+ s\b/);
    const order = [...host.querySelectorAll('section[aria-label^="Adversaires"] li')].map((li) => li.textContent ?? '');
    expect(order[0]).toContain('Queen_Zola');
    expect(order[1]).toContain('Ndombe_49');
    expect(order[1]).toContain('Hors ligne');
    expect(order[2]).toContain('Éliminé');
    expect(text()).toContain('46 + 4 = 50');
    expect(text()).toContain('CRASH (50)');
    expect(text()).toContain('46 − 10 = 36');
    expect(text()).toContain('Votre main (3/3)');
  });

  it('halo doré : visible quand c\'est mon tour, absent sinon, et le titre de l\'onglet change', async () => {
    document.title = 'Jeu 49';
    setup();
    await mount();
    expect(host.querySelector('[data-testid="turn-halo"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="turn-halo"]')!.className).toContain('halo');
    expect(document.title).toContain('À vous de jouer');
    await set({ game: game({ currentPlayerId: 'p2' }) });
    expect(host.querySelector('[data-testid="turn-halo"]')).toBeNull();
    expect(document.title).toBe('Jeu 49');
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
    const slider = dialog.querySelector('input[type="range"]') as HTMLInputElement;
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('49');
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

  it('bots : badge BOT dans l\'ordre de jeu', async () => {
    setup({ players: [player('me', 'Mael'), player('b1', 'Sphinx', { isBot: true }), player('b2', 'Zola', { isBot: true })], currentPlayerId: 'b1' });
    await mount();
    const chips = [...host.querySelectorAll('section[aria-label^="Adversaires"] li')].map((li) => li.textContent ?? '');
    expect(chips).toHaveLength(2);
    expect(chips.every((c) => c.includes('BOT'))).toBe(true);
    expect(chips[0]).toContain('Réfléchit');
  });

  it('relance d\'inactivité : « Êtes-vous toujours là ? » puis « Oui, je joue »', async () => {
    const stillHere = vi.fn().mockResolvedValue(undefined);
    setup({ players: game().players.map((p) => (p.playerId === 'me' ? { ...p, idle: true } : p)) });
    gameStore.setState({ stillHere, idleWarning: { key: 1, forfeitInMs: 120_000 } });
    await mount();
    const dialog = host.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('Êtes-vous toujours là ?');
    expect(dialog.textContent).toContain('2 minutes');
    await click(buttonByText('Oui, je joue'));
    expect(stillHere).toHaveBeenCalled();
  });

  it('un adversaire qui semble absent : l\'hôte peut l\'exclure, pas un simple joueur', async () => {
    const kickPlayer = vi.fn().mockResolvedValue(true);
    const away = { currentPlayerId: 'p2', players: game().players.map((p) => (p.playerId === 'p2' ? { ...p, idle: true } : p)) };
    setup(away);
    gameStore.setState({ kickPlayer });
    await mount();
    expect(text()).toContain('Semble absent');
    await click(buttonByText('Exclure'));
    expect(kickPlayer).toHaveBeenCalledWith('p2');

    await act(async () => root.unmount());
    root = createRoot(host);
    setup(away, { ...ME, playerId: 'p3' }, { hostId: 'me' });
    await mount();
    expect(buttonByText('Exclure')).toBeUndefined();
  });

  it('éliminé : spectateur sans main', async () => {
    setup({ currentPlayerId: 'p2', hand: [], players: game().players.map((p) => (p.playerId === 'me' ? { ...p, status: 'eliminated' as const, handCount: 0 } : p)) });
    await mount();
    expect(text()).toContain('Vous êtes éliminé');
    expect(text()).toContain('spectateur');
    expect(host.querySelector('[data-testid="turn-halo"]')).toBeNull();
  });

  it('fin de partie : victoire, classement du dernier éliminé au premier, raisons, relance par l\'hôte', async () => {
    const startGame = vi.fn().mockResolvedValue(true);
    setup({ status: 'finished', currentPlayerId: null, winnerId: 'me' });
    gameStore.setState({
      startGame,
      gameOver: { winnerId: 'me', wins: { me: 3 } },
      eliminations: [
        { playerId: 'p4', turn: 2, reason: 'over49', attempted: 52 },
        { playerId: 'p3', turn: 3, reason: 'disconnect' },
        { playerId: 'p2', turn: 5, reason: 'kicked' },
      ],
    });
    await mount();
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Victoire !');
    const rows = [...dialog.querySelectorAll('ol li')].map((li) => li.textContent ?? '');
    expect(rows[1]).toContain('Queen_Zola');
    expect(rows[1]).toContain("exclu par l'hôte");
    expect(rows[2]).toContain('Ndombe_49');
    expect(rows[3]).toContain('Baron_K');
    expect(rows[3]).toContain('(52)');
    await click(buttonByText('Nouvelle partie'));
    expect(startGame).toHaveBeenCalled();
  });

  it('fin de partie : un invité attend l\'hôte', async () => {
    setup({ status: 'finished', currentPlayerId: null, winnerId: 'p2' }, { ...ME, playerId: 'p3' });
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
