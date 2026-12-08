/**
 * @fileoverview Role deck sanitisation — custom ids allowed, enums clamped.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deckSeatTotal,
  sanitizeRoleDefinition,
  sanitizeRoleDeck,
} from './roleDeckValidation.js';
import { createDefaultPartyDeck } from './defaultRoles.js';

describe('sanitizeRoleDefinition', () => {
  it('accepts a custom role with valid enums', () => {
    const role = sanitizeRoleDefinition({
      id: 'custom_night_owl',
      name: 'Night Owl',
      faction: 'NEUTRAL',
      description: 'A custom solitary watcher.',
      colorHex: '#AABBCC',
      iconName: 'Moon',
      winCondition: 'LAST_SURVIVOR',
      count: 1,
      wakeSchedule: {
        frequency: 'ODD_NIGHTS',
        priority: 42,
        actionType: 'PASSIVE_INFO',
        timeMaskingDuration: 15_000,
        passiveInfoText: 'You hear wings.',
      },
    });
    assert.ok(role);
    assert.equal(role!.id, 'custom_night_owl');
    assert.equal(role!.faction, 'NEUTRAL');
    assert.equal(role!.wakeSchedule.frequency, 'ODD_NIGHTS');
    assert.equal(role!.wakeSchedule.passiveInfoText, 'You hear wings.');
  });

  it('rejects invalid ids', () => {
    assert.equal(sanitizeRoleDefinition({ id: '' }), null);
    assert.equal(sanitizeRoleDefinition({ id: '1bad' }), null);
    assert.equal(sanitizeRoleDefinition({ id: '../x' }), null);
    assert.equal(sanitizeRoleDefinition({ id: 'has space' }), null);
  });

  it('clamps count and falls back bad enums', () => {
    const role = sanitizeRoleDefinition({
      id: 'ok_role',
      name: 'Ok',
      faction: 'NOT_A_FACTION',
      winCondition: 'WIN_EVERYTHING',
      count: 99,
      colorHex: 'red',
      iconName: 'NotAnIcon',
      wakeSchedule: {
        frequency: 'SOMETIMES',
        actionType: 'EXPLODE',
        priority: -5,
        timeMaskingDuration: -1,
        resolutionBand: 'MAGIC',
      },
    });
    assert.ok(role);
    assert.equal(role!.count, 20);
    assert.equal(role!.faction, 'VILLAGE');
    assert.equal(role!.winCondition, 'ELIMINATE_ALL_IMPOSTORS');
    assert.equal(role!.colorHex, '#C4B5A0');
    assert.equal(role!.iconName, 'Users');
    assert.equal(role!.wakeSchedule.frequency, 'EVERY_NIGHT');
    assert.equal(role!.wakeSchedule.actionType, 'NONE');
    assert.equal(role!.wakeSchedule.priority, 0);
    assert.equal(role!.wakeSchedule.timeMaskingDuration, 0);
    assert.equal(role!.wakeSchedule.resolutionBand, undefined);
  });

  it('honours boolean flags and drops flags that do not fit the action', () => {
    const role = sanitizeRoleDefinition({
      id: 'guard_like',
      name: 'Guard',
      grantsProtection: true,
      isLethal: 'yes',
      inspectReveals: 'ROLE',
      wakeSchedule: {
        frequency: 'EVERY_NIGHT',
        actionType: 'SINGLE_TARGET',
        priority: 10,
        timeMaskingDuration: 20_000,
        resolutionBand: 'PROTECTION',
      },
    });
    assert.ok(role);
    assert.equal(role!.grantsProtection, true);
    assert.equal(role!.isLethal, undefined);
    assert.equal(role!.inspectReveals, undefined);
    assert.equal(role!.wakeSchedule.resolutionBand, 'PROTECTION');
  });

  it('keeps inspectReveals for inspections and re-derives a stale band', () => {
    const role = sanitizeRoleDefinition({
      id: 'seer_like',
      name: 'Seer',
      grantsProtection: true,
      inspectReveals: 'ROLE',
      wakeSchedule: {
        frequency: 'EVERY_NIGHT',
        actionType: 'INSPECT_TARGET',
        priority: 20,
        timeMaskingDuration: 20_000,
        resolutionBand: 'PROTECTION',
      },
    });
    assert.equal(role!.inspectReveals, 'ROLE');
    assert.equal(role!.grantsProtection, undefined);
    assert.equal(role!.wakeSchedule.resolutionBand, 'INVESTIGATION');
  });

  it('lets a custom single-target role kill', () => {
    const role = sanitizeRoleDefinition({
      id: 'custom_knife',
      name: 'Knife',
      faction: 'IMPOSTORS',
      isLethal: true,
      wakeSchedule: {
        frequency: 'EVERY_NIGHT',
        actionType: 'SINGLE_TARGET',
        priority: 36,
        timeMaskingDuration: 20_000,
      },
    });
    assert.equal(role!.isLethal, true);
    assert.equal(role!.wakeSchedule.resolutionBand, 'ATTACK');
  });

  it('turns a flagless single-target role into a protector, never a no-op', () => {
    const role = sanitizeRoleDefinition({
      id: 'custom_lamp',
      name: 'Lamp',
      wakeSchedule: {
        frequency: 'EVERY_NIGHT',
        actionType: 'SINGLE_TARGET',
        priority: 11,
        timeMaskingDuration: 20_000,
        resolutionBand: 'DELAYED',
      },
    });
    assert.equal(role!.grantsProtection, true);
    assert.equal(role!.wakeSchedule.resolutionBand, 'PROTECTION');
  });

  it('stores "Vince con" and aligns the win condition with it', () => {
    const shadowAlly = sanitizeRoleDefinition({
      id: 'custom_mole',
      name: 'Mole',
      faction: 'NEUTRAL',
      winsWith: 'IMPOSTORS',
      winCondition: 'LAST_SURVIVOR',
    });
    assert.equal(shadowAlly!.winsWith, 'IMPOSTORS');
    assert.equal(shadowAlly!.winCondition, 'EQUAL_OR_GREATER_THAN_VILLAGERS');

    const villageRole = sanitizeRoleDefinition({
      id: 'custom_lantern',
      name: 'Lantern',
      faction: 'VILLAGE',
      winCondition: 'LAST_SURVIVOR',
    });
    assert.equal(villageRole!.winCondition, 'ELIMINATE_ALL_IMPOSTORS');

    const bogus = sanitizeRoleDefinition({
      id: 'custom_x',
      name: 'X',
      winsWith: 'EVERYONE',
    });
    assert.equal(bogus!.winsWith, undefined);
  });
});

describe('sanitizeRoleDeck', () => {
  it('returns active default party deck for empty / non-array', () => {
    const expected = createDefaultPartyDeck();
    const a = sanitizeRoleDeck([]);
    const b = sanitizeRoleDeck(null);
    assert.equal(a.length, expected.length);
    assert.equal(b.length, expected.length);
    assert.ok(a.every((r) => r.count > 0));
  });

  it('drops count-0 rows from the party deck', () => {
    const deck = sanitizeRoleDeck([
      { id: 'cittadino', name: 'Citizen', count: 3, faction: 'VILLAGE' },
      { id: 'eco', name: 'Echo', count: 0, faction: 'VILLAGE' },
    ]);
    assert.equal(deck.length, 1);
    assert.equal(deck[0]!.id, 'cittadino');
  });

  it('keeps custom roles alongside catalog roles', () => {
    const deck = sanitizeRoleDeck([
      { id: 'cittadino', name: 'Citizen', count: 3, faction: 'VILLAGE' },
      {
        id: 'custom_fox',
        name: 'Fox',
        faction: 'SOLO',
        count: 1,
        winCondition: 'LAST_SURVIVOR',
        wakeSchedule: {
          frequency: 'EVERY_NIGHT',
          actionType: 'NONE',
          priority: 80,
          timeMaskingDuration: 0,
        },
      },
      { id: 'cittadino', name: 'Dup', count: 9 },
    ]);
    assert.equal(deck.length, 2);
    assert.equal(deck[0]!.id, 'cittadino');
    assert.equal(deck[0]!.count, 3);
    assert.equal(deck[1]!.id, 'custom_fox');
    assert.equal(deckSeatTotal(deck), 4);
  });
});
