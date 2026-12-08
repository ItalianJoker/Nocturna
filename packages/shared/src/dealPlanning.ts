/**
 * @fileoverview Deck ↔ table checks and card selection for the deal.
 *
 * The deal must never produce a match that is decided before it starts:
 * at least one Ombra seat, Ombre strictly fewer than everyone else, and at
 * least {@link MIN_PLAYERS} seats. When the deck has more copies than seats,
 * excess cards are trimmed proportionally per team instead of at random, so
 * an over-counted deck can never lose all of its Ombre.
 */

import type { RoleDefinition, RoleId } from './types.js';
import { MIN_PLAYERS } from './types.js';
import { roleWinSide } from './winConditions.js';

export type DealErrorCode =
  | 'tooFewPlayers'
  | 'notEnoughCards'
  | 'noShadowsInDeck'
  | 'shadowMajority';

export interface DealReadiness {
  ok: boolean;
  error?: DealErrorCode;
  /** Copies in the deck (count ≥ 1 roles only). */
  seats: number;
  players: number;
  /** True when the deck has more copies than seats (safe trim applies). */
  willTrim: boolean;
  /** Ombre seats that would be dealt. */
  shadowSeats: number;
}

export type DealPlan =
  | { ok: true; cards: RoleId[] }
  | { ok: false; error: DealErrorCode; seats: number; players: number };

function expand(deck: RoleDefinition[]): { shadow: RoleId[]; other: RoleId[] } {
  const shadow: RoleId[] = [];
  const other: RoleId[] = [];
  for (const role of deck) {
    const copies = Math.max(0, Math.floor(role.count));
    const bucket = roleWinSide(role) === 'IMPOSTORS' ? shadow : other;
    for (let i = 0; i < copies; i++) bucket.push(role.id);
  }
  return { shadow, other };
}

/** Largest Ombre count that is still a strict minority of `players`. */
export function maxShadowSeats(players: number): number {
  return Math.max(0, Math.floor((players - 1) / 2));
}

function shadowTarget(
  shadowCards: number,
  totalCards: number,
  players: number,
): number {
  if (shadowCards === 0 || players <= 0) return 0;
  if (totalCards <= players) return shadowCards;
  const proportional = Math.round((shadowCards * players) / totalCards);
  return Math.min(
    shadowCards,
    Math.max(1, Math.min(maxShadowSeats(players), proportional)),
  );
}

/**
 * Validates a deck against the number of playing (non-Master) seats without
 * dealing. Shared by the server deal and the lobby Deal button.
 */
export function checkDealReadiness(
  deck: RoleDefinition[],
  players: number,
): DealReadiness {
  const { shadow, other } = expand(deck);
  const seats = shadow.length + other.length;
  const shadowSeats = shadowTarget(shadow.length, seats, players);
  const base = {
    seats,
    players,
    willTrim: seats > players,
    shadowSeats,
  };
  if (players < MIN_PLAYERS) return { ...base, ok: false, error: 'tooFewPlayers' };
  if (seats < players) return { ...base, ok: false, error: 'notEnoughCards' };
  if (shadow.length === 0) return { ...base, ok: false, error: 'noShadowsInDeck' };
  if (
    shadowSeats > maxShadowSeats(players) ||
    players - shadowSeats > other.length
  ) {
    return { ...base, ok: false, error: 'shadowMajority' };
  }
  return { ...base, ok: true };
}

function shuffleInPlace<T>(arr: T[], random: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
}

/**
 * Picks exactly `players` shuffled role cards from the deck, or explains why
 * the deal is refused.
 */
export function planDeal(
  deck: RoleDefinition[],
  players: number,
  random: () => number = Math.random,
): DealPlan {
  const readiness = checkDealReadiness(deck, players);
  if (!readiness.ok) {
    return {
      ok: false,
      error: readiness.error!,
      seats: readiness.seats,
      players,
    };
  }
  const { shadow, other } = expand(deck);
  shuffleInPlace(shadow, random);
  shuffleInPlace(other, random);
  const cards = [
    ...shadow.slice(0, readiness.shadowSeats),
    ...other.slice(0, players - readiness.shadowSeats),
  ];
  shuffleInPlace(cards, random);
  return { ok: true, cards };
}
