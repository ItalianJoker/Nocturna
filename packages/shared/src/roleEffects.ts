/**
 * @fileoverview Keeps a role's night action, resolution band and effect flags
 * coherent. The engine reads `resolutionBand` + `grantsProtection` /
 * `isLethal` / `inspectReveals`; editors only pick an action and an effect,
 * and everything else is derived here so an "inspect" can never protect and a
 * single-target pick can never silently become a no-op.
 */

import type { ActionType, ResolutionBand, RoleDefinition } from './types.js';

export type RoleEffect =
  | 'PROTECT'
  | 'KILL'
  | 'INSPECT_FACTION'
  | 'INSPECT_ROLE'
  | 'NONE';

/** Effects selectable for an action type; the first one is the default. */
export function effectsForAction(actionType: ActionType): RoleEffect[] {
  switch (actionType) {
    case 'SINGLE_TARGET':
      return ['PROTECT', 'KILL'];
    case 'INSPECT_TARGET':
      return ['INSPECT_FACTION', 'INSPECT_ROLE'];
    case 'FACTION_VOTE':
      return ['KILL'];
    case 'PASSIVE_INFO':
    case 'NONE':
      return ['NONE'];
    default: {
      const _exhaustive: never = actionType;
      return _exhaustive;
    }
  }
}

/** Current effect of a role, read from its flags and band. */
export function roleEffect(role: RoleDefinition): RoleEffect {
  const { actionType, resolutionBand } = role.wakeSchedule;
  switch (actionType) {
    case 'SINGLE_TARGET':
      if (role.isLethal) return 'KILL';
      if (role.grantsProtection) return 'PROTECT';
      return resolutionBand === 'ATTACK' ? 'KILL' : 'PROTECT';
    case 'INSPECT_TARGET':
      return role.inspectReveals === 'ROLE' ? 'INSPECT_ROLE' : 'INSPECT_FACTION';
    case 'FACTION_VOTE':
      return 'KILL';
    default:
      return 'NONE';
  }
}

function bandForEffect(effect: RoleEffect): ResolutionBand | undefined {
  switch (effect) {
    case 'PROTECT':
      return 'PROTECTION';
    case 'KILL':
      return 'ATTACK';
    case 'INSPECT_FACTION':
    case 'INSPECT_ROLE':
      return 'INVESTIGATION';
    default:
      return undefined;
  }
}

/**
 * Returns a copy of `role` using `actionType` + `effect`, with band and flags
 * re-derived. An effect that does not fit the action falls back to the
 * action's default effect.
 */
export function withRoleEffect(
  role: RoleDefinition,
  actionType: ActionType,
  effect?: RoleEffect,
): RoleDefinition {
  const allowed = effectsForAction(actionType);
  const chosen = effect && allowed.includes(effect) ? effect : allowed[0]!;

  const {
    grantsProtection: _p,
    isLethal: _l,
    inspectReveals: _i,
    ...rest
  } = role;
  const { resolutionBand: _b, ...schedule } = role.wakeSchedule;

  const next: RoleDefinition = {
    ...rest,
    wakeSchedule: { ...schedule, actionType },
  };
  const band = bandForEffect(chosen);
  if (band) next.wakeSchedule.resolutionBand = band;
  if (chosen === 'PROTECT') next.grantsProtection = true;
  if (chosen === 'KILL') next.isLethal = true;
  if (chosen === 'INSPECT_FACTION') next.inspectReveals = 'FACTION';
  if (chosen === 'INSPECT_ROLE') next.inspectReveals = 'ROLE';
  return next;
}

/** Re-derives band and flags from the role's own action and effect. */
export function normalizeRoleEffect(role: RoleDefinition): RoleDefinition {
  return withRoleEffect(role, role.wakeSchedule.actionType, roleEffect(role));
}
