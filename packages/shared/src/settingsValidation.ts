/**
 * @fileoverview Whitelist + clamp for Host-submitted room settings
 * (lobby edits, room creation, preset import). Unknown keys are dropped and
 * invalid values are ignored rather than persisted.
 */

import type { RoomSettings } from './types.js';

const DURATION_LIMITS = {
  discussionDurationMs: [5_000, 3_600_000],
  tribunalDurationMs: [5_000, 3_600_000],
  defaultNightTurnDurationMs: [5_000, 600_000],
  dawnDurationMs: [1_000, 600_000],
  ballotRevealDurationMs: [1_000, 600_000],
} as const satisfies Partial<Record<keyof RoomSettings, readonly [number, number]>>;

export const SETTINGS_LIMITS = {
  durations: DURATION_LIMITS,
  assistedTimerMultiplier: [1, 10] as const,
  roomNameMax: 64,
};

function clamp(n: number, [min, max]: readonly [number, number]): number {
  return Math.max(min, Math.min(max, n));
}

function finite(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Returns only the valid, clamped subset of `raw` as a settings patch.
 */
export function sanitizeSettingsPatch(raw: unknown): Partial<RoomSettings> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const o = raw as Record<string, unknown>;
  const out: Partial<RoomSettings> = {};

  if (typeof o.roomName === 'string') {
    out.roomName = o.roomName.slice(0, SETTINGS_LIMITS.roomNameMax);
  }
  if (o.moderatorMode === 'AUTOMATED' || o.moderatorMode === 'ASSISTED') {
    out.moderatorMode = o.moderatorMode;
  }
  if (o.hapticPolicy === 'NONE' || o.hapticPolicy === 'UNIVERSAL_HEARTBEAT') {
    out.hapticPolicy = o.hapticPolicy;
  }
  if (typeof o.ambientAudioEnabled === 'boolean') {
    out.ambientAudioEnabled = o.ambientAudioEnabled;
  }
  if (o.tieBreakPolicy === 'NO_ELIMINATION' || o.tieBreakPolicy === 'RUNOFF') {
    out.tieBreakPolicy = o.tieBreakPolicy;
  }
  if (o.voteVisibility === 'SECRET' || o.voteVisibility === 'PUBLIC') {
    out.voteVisibility = o.voteVisibility;
  }
  for (const key of Object.keys(DURATION_LIMITS) as Array<
    keyof typeof DURATION_LIMITS
  >) {
    const n = finite(o[key]);
    if (n !== null && n > 0) out[key] = Math.round(clamp(n, DURATION_LIMITS[key]));
  }
  const mult = finite(o.assistedTimerMultiplier);
  if (mult !== null && mult > 0) {
    out.assistedTimerMultiplier = clamp(
      mult,
      SETTINGS_LIMITS.assistedTimerMultiplier,
    );
  }
  return out;
}
