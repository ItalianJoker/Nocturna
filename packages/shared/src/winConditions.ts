/**
 * @fileoverview Win-condition evaluation for Nocturna.
 *
 * Evaluated exclusively on the server after dawn resolution and after tribunal
 * eliminations. Clients only render the `ending` block from sanitised state.
 *
 * Model (team affiliation):
 * - Every role belongs to a team ({@link WinSide}) or is independent.
 *   The team comes from `winsWith` ("Vince con"), else from `faction`
 *   (VILLAGE → Villaggio, IMPOSTORS → Ombre), else from a team
 *   `winCondition`. NEUTRAL / SOLO roles with `LAST_SURVIVOR` /
 *   `CUSTOM_SURVIVE` and no `winsWith` are independent.
 * - When a team wins, every member of that team wins — fallen ones too.
 * - Independents never block or steal a team win: `CUSTOM_SURVIVE` co-wins
 *   when alive at any terminal state; `LAST_SURVIVOR` wins only when no team
 *   member is left alive and it is the sole survivor.
 */

import type {
  Faction,
  Player,
  RoleDefinition,
  RoleId,
  WinCondition,
  WinSide,
} from './types.js';

export interface WinCheckResult {
  terminal: boolean;
  winningFaction: Faction | 'NONE' | null;
  winningPlayerIds: string[];
  summary: string;
}

/**
 * Team a role wins with, or null for independents.
 */
export function roleWinSide(
  role: Pick<RoleDefinition, 'faction' | 'winCondition' | 'winsWith'>,
): WinSide | null {
  if (role.winsWith === 'VILLAGE' || role.winsWith === 'IMPOSTORS') {
    return role.winsWith;
  }
  if (role.faction === 'VILLAGE') return 'VILLAGE';
  if (role.faction === 'IMPOSTORS') return 'IMPOSTORS';
  if (role.winCondition === 'ELIMINATE_ALL_IMPOSTORS') return 'VILLAGE';
  if (role.winCondition === 'EQUAL_OR_GREATER_THAN_VILLAGERS') return 'IMPOSTORS';
  return null;
}

/** Team win condition matching a side. */
export function winConditionForSide(side: WinSide): WinCondition {
  return side === 'VILLAGE'
    ? 'ELIMINATE_ALL_IMPOSTORS'
    : 'EQUAL_OR_GREATER_THAN_VILLAGERS';
}

/** True for players who take part in the current match (not Master / queued). */
export function isInPlay(player: Player): boolean {
  return !player.isMaster && !player.isQueued && !!player.roleId;
}

function roleOf(
  player: Player,
  roles: Map<RoleId, RoleDefinition>,
): RoleDefinition | undefined {
  if (!player.roleId) return undefined;
  return roles.get(player.roleId);
}

/**
 * Counts alive in-play players by faction (display / inspection buckets).
 */
export function countAliveByFaction(
  players: Player[],
  roles: RoleDefinition[],
): Record<Faction, number> {
  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const counts: Record<Faction, number> = {
    VILLAGE: 0,
    IMPOSTORS: 0,
    NEUTRAL: 0,
    SOLO: 0,
  };
  for (const p of players) {
    if (!p.isAlive || !isInPlay(p)) continue;
    const role = roleOf(p, roleMap);
    if (!role) continue;
    counts[role.faction] += 1;
  }
  return counts;
}

/**
 * Counts alive in-play players by team; independents are bucketed separately.
 */
export function countAliveBySide(
  players: Player[],
  roles: RoleDefinition[],
): { VILLAGE: number; IMPOSTORS: number; INDEPENDENT: number } {
  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const counts = { VILLAGE: 0, IMPOSTORS: 0, INDEPENDENT: 0 };
  for (const p of players) {
    if (!p.isAlive || !isInPlay(p)) continue;
    const role = roleOf(p, roleMap);
    if (!role) continue;
    const side = roleWinSide(role);
    if (side) counts[side] += 1;
    else counts.INDEPENDENT += 1;
  }
  return counts;
}

/**
 * Determines whether the game has reached a terminal state.
 *
 * Order of checks:
 * 1. Nobody in play alive → draw (`NONE`).
 * 2. No Ombre alive and at least one Villaggio member alive → Villaggio wins.
 * 3. Ombre alive ≥ every other living player → Ombre win.
 * 4. Only independents alive → the sole `LAST_SURVIVOR` / `CUSTOM_SURVIVE`
 *    survivor wins, or every alive `CUSTOM_SURVIVE` co-wins; otherwise draw.
 *
 * Alive `CUSTOM_SURVIVE` independents are added to the winners of 2 and 3.
 */
export function evaluateWinConditions(
  players: Player[],
  roles: RoleDefinition[],
): WinCheckResult {
  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const inPlay = players.filter(isInPlay);
  const alive = inPlay.filter((p) => p.isAlive);
  const counts = countAliveBySide(players, roles);

  const sideOf = (p: Player) => {
    const r = roleOf(p, roleMap);
    return r ? roleWinSide(r) : null;
  };
  const survivingIndependents = alive.filter((p) => {
    const r = roleOf(p, roleMap);
    return !!r && roleWinSide(r) === null && r.winCondition === 'CUSTOM_SURVIVE';
  });
  const teamWinners = (side: WinSide) => [
    ...inPlay.filter((p) => sideOf(p) === side).map((p) => p.id),
    ...survivingIndependents.map((p) => p.id),
  ];

  if (alive.length === 0) {
    return {
      terminal: true,
      winningFaction: 'NONE',
      winningPlayerIds: [],
      summary: 'Nessun sopravvissuto. Pareggio.',
    };
  }

  if (counts.IMPOSTORS === 0 && counts.VILLAGE > 0) {
    return {
      terminal: true,
      winningFaction: 'VILLAGE',
      winningPlayerIds: teamWinners('VILLAGE'),
      summary: 'Le Ombre sono state eliminate. Il Villaggio sopravvive.',
    };
  }

  if (
    counts.IMPOSTORS > 0 &&
    counts.IMPOSTORS >= counts.VILLAGE + counts.INDEPENDENT
  ) {
    return {
      terminal: true,
      winningFaction: 'IMPOSTORS',
      winningPlayerIds: teamWinners('IMPOSTORS'),
      summary: 'Le Ombre eguagliano o superano il Villaggio. La notte ha vinto.',
    };
  }

  if (counts.IMPOSTORS === 0 && counts.VILLAGE === 0) {
    if (alive.length === 1) {
      const sole = alive[0]!;
      const role = roleOf(sole, roleMap);
      if (
        role?.winCondition === 'LAST_SURVIVOR' ||
        role?.winCondition === 'CUSTOM_SURVIVE'
      ) {
        return {
          terminal: true,
          winningFaction: role.faction,
          winningPlayerIds: [sole.id],
          summary: `${sole.displayName} (${role.name}) è l'unico sopravvissuto.`,
        };
      }
    }
    if (survivingIndependents.length > 0) {
      const first = roleOf(survivingIndependents[0]!, roleMap);
      return {
        terminal: true,
        winningFaction: first?.faction ?? 'NEUTRAL',
        winningPlayerIds: survivingIndependents.map((p) => p.id),
        summary: 'Restano solo i sopravvissuti indipendenti.',
      };
    }
    return {
      terminal: true,
      winningFaction: 'NONE',
      winningPlayerIds: [],
      summary: 'Nessuna squadra sopravvive. Pareggio.',
    };
  }

  return {
    terminal: false,
    winningFaction: null,
    winningPlayerIds: [],
    summary: '',
  };
}
