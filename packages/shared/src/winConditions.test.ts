/**
 * @fileoverview Unit tests for win-condition evaluation.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  countAliveByFaction,
  evaluateWinConditions,
} from './winConditions.js';
import { createDefaultRoleDeck } from './defaultRoles.js';
import type { Player, RoleDefinition } from './types.js';

function makePlayer(
  partial: Partial<Player> & Pick<Player, 'id' | 'displayName'>,
): Player {
  return {
    sessionToken: `tok-${partial.id}`,
    socketId: null,
    isHost: false,
    isMaster: false,
    isConnected: true,
    isAlive: true,
    roleId: null,
    isProtected: false,
    markedForDeath: false,
    joinedAt: Date.now(),
    ...partial,
  };
}

const deck = createDefaultRoleDeck();

describe('countAliveByFaction', () => {
  it('ignores masters and dead players', () => {
    const players = [
      makePlayer({ id: '1', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: '2', displayName: 'O', roleId: 'ombra' }),
      makePlayer({
        id: '3',
        displayName: 'Dead',
        roleId: 'cittadino',
        isAlive: false,
      }),
      makePlayer({
        id: 'm',
        displayName: 'Master',
        isMaster: true,
        roleId: null,
      }),
    ];
    const counts = countAliveByFaction(players, deck);
    assert.equal(counts.VILLAGE, 1);
    assert.equal(counts.IMPOSTORS, 1);
  });
});

describe('evaluateWinConditions', () => {
  it('village wins when no impostors remain', () => {
    const players = [
      makePlayer({ id: '1', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: '2', displayName: 'G', roleId: 'guardia' }),
    ];
    const result = evaluateWinConditions(players, deck);
    assert.equal(result.terminal, true);
    assert.equal(result.winningFaction, 'VILLAGE');
    assert.ok(result.winningPlayerIds.includes('1'));
  });

  it('impostors win when count >= village', () => {
    const players = [
      makePlayer({ id: '1', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: '2', displayName: 'O1', roleId: 'ombra' }),
      makePlayer({ id: '3', displayName: 'O2', roleId: 'ombra' }),
    ];
    const result = evaluateWinConditions(players, deck);
    assert.equal(result.terminal, true);
    assert.equal(result.winningFaction, 'IMPOSTORS');
  });

  it('draw when zero alive non-masters', () => {
    const players = [
      makePlayer({
        id: '1',
        displayName: 'Dead',
        roleId: 'cittadino',
        isAlive: false,
      }),
      makePlayer({ id: 'm', displayName: 'Master', isMaster: true }),
    ];
    const result = evaluateWinConditions(players, deck);
    assert.equal(result.terminal, true);
    assert.equal(result.winningFaction, 'NONE');
  });

  it('sole LAST_SURVIVOR wins alone', () => {
    const players = [
      makePlayer({ id: 'solo', displayName: 'Solo', roleId: 'vagabondo' }),
      makePlayer({ id: 'v', displayName: 'V', roleId: 'cittadino', isAlive: false }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra', isAlive: false }),
    ];
    const result = evaluateWinConditions(players, deck);
    assert.equal(result.terminal, true);
    assert.equal(result.winningFaction, 'SOLO');
    assert.deepEqual(result.winningPlayerIds, ['solo']);
  });

  it('a living solo neither blocks nor steals the Village win', () => {
    const players = [
      makePlayer({ id: 'v', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: 'solo', displayName: 'Solo', roleId: 'vagabondo' }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra', isAlive: false }),
    ];
    const result = evaluateWinConditions(players, deck);
    assert.equal(result.winningFaction, 'VILLAGE');
    assert.deepEqual(result.winningPlayerIds, ['v']);
  });

  it('a living solo counts against Ombre parity like any non-Ombra', () => {
    const players = [
      makePlayer({ id: 'v', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: 'solo', displayName: 'Solo', roleId: 'vagabondo' }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra' }),
    ];
    assert.equal(evaluateWinConditions(players, deck).terminal, false);
  });

  it('fallen team members win with their team (faction affiliation)', () => {
    const players = [
      makePlayer({ id: 'seer', displayName: 'Seer', roleId: 'oracolo', isAlive: false }),
      makePlayer({ id: 'v', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra', isAlive: false }),
      makePlayer({ id: 'sim', displayName: 'Sim', roleId: 'simulacro', isAlive: false }),
    ];
    const village = evaluateWinConditions(players, deck);
    assert.equal(village.winningFaction, 'VILLAGE');
    assert.deepEqual(village.winningPlayerIds.sort(), ['seer', 'v']);

    const shadowsWin = [
      makePlayer({ id: 'v', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra' }),
      makePlayer({ id: 'sim', displayName: 'Sim', roleId: 'simulacro', isAlive: false }),
    ];
    const shadows = evaluateWinConditions(shadowsWin, deck);
    assert.equal(shadows.winningFaction, 'IMPOSTORS');
    assert.deepEqual(shadows.winningPlayerIds.sort(), ['o', 'sim']);
  });

  it('a custom role with "Vince con: Ombre" wins with the Ombre and counts on their side', () => {
    const mole: RoleDefinition = {
      id: 'custom_mole',
      name: 'Talpa',
      faction: 'NEUTRAL',
      winsWith: 'IMPOSTORS',
      description: '',
      colorHex: '#ccc',
      iconName: 'Moon',
      winCondition: 'EQUAL_OR_GREATER_THAN_VILLAGERS',
      count: 1,
      wakeSchedule: {
        frequency: 'EVERY_NIGHT',
        priority: 99,
        actionType: 'NONE',
        timeMaskingDuration: 0,
      },
    };
    const roles = [...deck, mole];
    const players = [
      makePlayer({ id: 'v', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: 'mole', displayName: 'Mole', roleId: 'custom_mole' }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra', isAlive: false }),
    ];
    const result = evaluateWinConditions(players, roles);
    assert.equal(result.winningFaction, 'IMPOSTORS');
    assert.deepEqual(result.winningPlayerIds.sort(), ['mole', 'o']);
  });

  it('a custom role with "Vince con: Villaggio" wins with the Village', () => {
    const lantern: RoleDefinition = {
      id: 'custom_lantern',
      name: 'Lanterna',
      faction: 'NEUTRAL',
      winsWith: 'VILLAGE',
      description: '',
      colorHex: '#ccc',
      iconName: 'Moon',
      winCondition: 'ELIMINATE_ALL_IMPOSTORS',
      count: 1,
      wakeSchedule: {
        frequency: 'EVERY_NIGHT',
        priority: 99,
        actionType: 'NONE',
        timeMaskingDuration: 0,
      },
    };
    const players = [
      makePlayer({ id: 'l', displayName: 'L', roleId: 'custom_lantern' }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra', isAlive: false }),
    ];
    const result = evaluateWinConditions(players, [...deck, lantern]);
    assert.equal(result.winningFaction, 'VILLAGE');
    assert.deepEqual(result.winningPlayerIds, ['l']);
  });

  it('CUSTOM_SURVIVE independents co-win when alive at a terminal state', () => {
    const survivor: RoleDefinition = {
      id: 'custom_survivor',
      name: 'Superstite',
      faction: 'NEUTRAL',
      description: '',
      colorHex: '#ccc',
      iconName: 'Moon',
      winCondition: 'CUSTOM_SURVIVE',
      count: 1,
      wakeSchedule: {
        frequency: 'EVERY_NIGHT',
        priority: 99,
        actionType: 'NONE',
        timeMaskingDuration: 0,
      },
    };
    const players = [
      makePlayer({ id: 'v', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: 's', displayName: 'S', roleId: 'custom_survivor' }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra', isAlive: false }),
    ];
    const result = evaluateWinConditions(players, [...deck, survivor]);
    assert.equal(result.winningFaction, 'VILLAGE');
    assert.deepEqual(result.winningPlayerIds.sort(), ['s', 'v']);
  });

  it('queued players are ignored by win math', () => {
    const players = [
      makePlayer({ id: 'v', displayName: 'V', roleId: 'cittadino' }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra', isAlive: false }),
      makePlayer({ id: 'q', displayName: 'Q', isQueued: true, isAlive: false }),
    ];
    const result = evaluateWinConditions(players, deck);
    assert.equal(result.winningFaction, 'VILLAGE');
    assert.deepEqual(result.winningPlayerIds, ['v']);
  });

  it('two lone survivors with no team left end in a draw', () => {
    const players = [
      makePlayer({ id: 'a', displayName: 'A', roleId: 'vagabondo' }),
      makePlayer({ id: 'b', displayName: 'B', roleId: 'crocevia' }),
      makePlayer({ id: 'o', displayName: 'O', roleId: 'ombra', isAlive: false }),
    ];
    const result = evaluateWinConditions(players, deck);
    assert.equal(result.terminal, true);
    assert.equal(result.winningFaction, 'NONE');
  });

  it('non-terminal while both factions still balanced', () => {
    const players = [
      makePlayer({ id: '1', displayName: 'V1', roleId: 'cittadino' }),
      makePlayer({ id: '2', displayName: 'V2', roleId: 'guardia' }),
      makePlayer({ id: '3', displayName: 'O', roleId: 'ombra' }),
    ];
    const result = evaluateWinConditions(players, deck);
    assert.equal(result.terminal, false);
    assert.equal(result.winningFaction, null);
  });
});
