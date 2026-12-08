/**
 * @fileoverview Stable error codes returned in socket acks (`error` field).
 * Clients render them through i18n (`errors.<code>`); `errorParams` carries
 * interpolation values. Codes are part of the socket contract — do not
 * rename without updating both locale files.
 */

import type { DealErrorCode } from './dealPlanning.js';

export const ERROR_CODES = [
  'internal',
  'invalidPayload',
  'notAuthenticated',
  'invalidRoom',
  'roomNotFound',
  'invalidSession',
  'playerNotFound',
  'hostOnly',
  'masterOnly',
  'permissionDenied',
  'lobbyOnly',
  'assistedOnly',
  'invalidPreset',
  'notInLobby',
  'needOneMaster',
  'rolesNotDealt',
  'notNight',
  'invalidTurn',
  'notAwake',
  'eliminated',
  'invalidTarget',
  'tribunalClosed',
  'cannotVote',
  'targetNotInRunoff',
  'noAdvance',
  'actionNotFound',
  'phaseNotAllowed',
  'notPausable',
  'queued',
  'tooFewPlayers',
  'notEnoughCards',
  'noShadowsInDeck',
  'shadowMajority',
] as const satisfies readonly (string | DealErrorCode)[];

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Standard failure ack. */
export interface AckError {
  ok: false;
  error: ErrorCode;
  errorParams?: Record<string, string | number>;
}

export type AckResult = { ok: true } | AckError;

export function fail(
  error: ErrorCode,
  errorParams?: Record<string, string | number>,
): AckError {
  return errorParams ? { ok: false, error, errorParams } : { ok: false, error };
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return (
    typeof value === 'string' &&
    (ERROR_CODES as readonly string[]).includes(value)
  );
}
