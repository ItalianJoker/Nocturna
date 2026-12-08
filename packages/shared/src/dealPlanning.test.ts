/**
 * @fileoverview Deal guards: minimum players, deck size, Ombre presence and
 * safe trimming of over-counted decks.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkDealReadiness, maxShadowSeats, planDeal } from './dealPlanning.js';
import { createDefaultPartyDeck, deckFromCounts } from './defaultRoles.js';
import { deckFromRecommended, RECOMMENDED_SETUPS } from './recommendedSetups.js';
import { MIN_PLAYERS } from './types.js';

const SHADOW_IDS = new Set(['ombra', 'caccianotte', 'artiglio', 'fiamma_fredda', 'simulacro']);

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('checkDealReadiness', () => {
  it('requires the minimum player count', () => {
    const r = checkDealReadiness(createDefaultPartyDeck(), MIN_PLAYERS - 1);
    assert.equal(r.ok, false);
    assert.equal(r.error, 'tooFewPlayers');
  });

  it('refuses when there are fewer copies than players', () => {
    const r = checkDealReadiness(deckFromCounts({ ombra: 1, cittadino: 3 }), 6);
    assert.equal(r.error, 'notEnoughCards');
  });

  it('refuses a deck with no Ombre', () => {
    const r = checkDealReadiness(deckFromCounts({ cittadino: 5, guardia: 1 }), 6);
    assert.equal(r.error, 'noShadowsInDeck');
  });

  it('refuses an exact deck where Ombre are not a strict minority', () => {
    const r = checkDealReadiness(deckFromCounts({ ombra: 2, cittadino: 2 }), 4);
    assert.equal(r.error, 'shadowMajority');
  });

  it('accepts an exact recommended deck', () => {
    for (const setup of RECOMMENDED_SETUPS) {
      const r = checkDealReadiness(deckFromRecommended(setup), setup.minPlayers);
      assert.equal(r.ok, true, setup.id);
      assert.equal(r.willTrim, false);
    }
  });
});

describe('planDeal', () => {
  it('deals exactly one card per player', () => {
    const plan = planDeal(createDefaultPartyDeck(), 8, seededRandom(1));
    assert.ok(plan.ok);
    assert.equal(plan.cards.length, 8);
  });

  it('never trims away every Ombra from an over-counted deck', () => {
    const sixSeat = deckFromRecommended(RECOMMENDED_SETUPS[0]!);
    for (let seed = 0; seed < 300; seed++) {
      for (const players of [4, 5]) {
        const plan = planDeal(sixSeat, players, seededRandom(seed));
        assert.ok(plan.ok);
        const shadows = plan.cards.filter((c) => SHADOW_IDS.has(c)).length;
        assert.ok(shadows >= 1, `seed ${seed} players ${players}`);
        assert.ok(shadows <= maxShadowSeats(players));
      }
    }
  });

  it('keeps Ombre proportional when trimming the default deck', () => {
    for (let seed = 0; seed < 100; seed++) {
      const plan = planDeal(createDefaultPartyDeck(), 5, seededRandom(seed));
      assert.ok(plan.ok);
      const shadows = plan.cards.filter((c) => SHADOW_IDS.has(c)).length;
      assert.equal(shadows, 1);
      assert.equal(plan.cards.length, 5);
    }
  });

  it('caps Ombre at a strict minority when a shadow-heavy deck is trimmed', () => {
    const deck = deckFromCounts({ ombra: 5, cittadino: 5 });
    const plan = planDeal(deck, 6, seededRandom(3));
    assert.ok(plan.ok);
    const shadows = plan.cards.filter((c) => c === 'ombra').length;
    assert.equal(shadows, 2);
  });

  it('returns the refusal reason instead of cards', () => {
    const plan = planDeal(deckFromCounts({ cittadino: 6 }), 6);
    assert.equal(plan.ok, false);
    if (!plan.ok) assert.equal(plan.error, 'noShadowsInDeck');
  });
});
