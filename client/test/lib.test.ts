import { describe, expect, it } from 'vitest';
import { computeNewTotal, createDeck } from '../../src/engine';
import { cardName, effectLabel, formula, previewTotal, wouldCrash } from '../src/lib/cards';
import { errorText } from '../src/lib/messages';
import { opponentsInPlayOrder } from '../src/lib/seats';
import type { Card } from '../src/net/types';

describe('previewTotal : parité avec le moteur du serveur', () => {
  it('donne le même résultat que le serveur pour les 42 cartes sur tous les totaux de 0 à 49', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(42);
    for (const card of deck) {
      for (let total = 0; total <= 49; total++) {
        const joker = (total * 7) % 50;
        expect(previewTotal(total, card as Card, card.rank === 'JOKER' ? joker : undefined)).toBe(
          computeNewTotal(total, card, card.rank === 'JOKER' ? joker : undefined),
        );
      }
    }
  });

  it('détecte le crash à 50 et plus, jamais à 49', () => {
    const c = (rank: Card['rank']): Card => ({ id: 'x', rank, suit: 'S' });
    expect(wouldCrash(45, c(4))).toBe(false); // 49
    expect(wouldCrash(45, c(5))).toBe(true); // 50
    expect(wouldCrash(49, c(9))).toBe(false);
    expect(wouldCrash(49, c(10))).toBe(false);
    expect(wouldCrash(49, { id: 'j', rank: 'JOKER', suit: null })).toBe(false);
  });
});

describe('libellés', () => {
  it('nomme les cartes en français', () => {
    expect(cardName({ id: '1H', rank: 1, suit: 'H' })).toBe('As de cœur');
    expect(cardName({ id: '8S', rank: 8, suit: 'S' })).toBe('8 de pique');
    expect(cardName({ id: 'JK1', rank: 'JOKER', suit: null })).toBe('Joker');
  });
  it('affiche l\'effet et la formule', () => {
    const c = (rank: Card['rank']): Card => ({ id: 'x', rank, suit: 'D' });
    expect(effectLabel(c(4))).toBe('+4');
    expect(effectLabel(c(9))).toBe('Maintien');
    expect(effectLabel(c(10))).toBe('−10');
    expect(formula(46, c(4))).toBe('46 + 4 = 50');
    expect(formula(46, c(10))).toBe('46 − 10 = 36');
    expect(formula(5, c(10))).toBe('5 → 0');
    expect(formula(30, c(9))).toBe('30 inchangé');
  });
  it('traduit tous les codes d\'erreur du serveur', () => {
    for (const code of ['NOT_YOUR_TURN', 'TABLE_FULL', 'TABLE_NOT_FOUND', 'NAME_TAKEN', 'GAME_IN_PROGRESS', 'RATE_LIMITED']) {
      expect(errorText(code)).not.toBe('Une erreur est survenue.');
    }
    expect(errorText('CODE_INCONNU')).toBe('Une erreur est survenue.');
  });
});

describe('opponentsInPlayOrder', () => {
  const players = ['A', 'B', 'C', 'D'].map((playerId) => ({ playerId }));
  it('commence par le joueur qui joue juste après moi', () => {
    expect(opponentsInPlayOrder(players, 'B').map((p) => p.playerId)).toEqual(['C', 'D', 'A']);
    expect(opponentsInPlayOrder(players, 'D').map((p) => p.playerId)).toEqual(['A', 'B', 'C']);
  });
  it('garde tout le monde pour un spectateur inconnu', () => {
    expect(opponentsInPlayOrder(players, 'Z')).toHaveLength(4);
  });
});
