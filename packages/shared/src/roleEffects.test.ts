/**
 * @fileoverview Action ↔ effect coherence for editor changes.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultRoleDeck } from './defaultRoles.js';
import { normalizeRoleEffect, roleEffect, withRoleEffect } from './roleEffects.js';
import { roleDecksEqual } from './defaultRoles.js';

const catalog = createDefaultRoleDeck();
const byId = (id: string) => catalog.find((r) => r.id === id)!;

describe('roleEffects', () => {
  it('leaves every catalog role unchanged', () => {
    const normalized = catalog.map(normalizeRoleEffect);
    assert.ok(roleDecksEqual(catalog, normalized));
  });

  it('switching Custode to inspect drops the protection band and flag', () => {
    const next = withRoleEffect(byId('guardia'), 'INSPECT_TARGET');
    assert.equal(next.wakeSchedule.resolutionBand, 'INVESTIGATION');
    assert.equal(next.grantsProtection, undefined);
    assert.equal(next.inspectReveals, 'FACTION');
    assert.equal(roleEffect(next), 'INSPECT_FACTION');
  });

  it('a single-target role can be turned into a killer', () => {
    const next = withRoleEffect(byId('guardia'), 'SINGLE_TARGET', 'KILL');
    assert.equal(next.isLethal, true);
    assert.equal(next.grantsProtection, undefined);
    assert.equal(next.wakeSchedule.resolutionBand, 'ATTACK');
  });

  it('switching to a passive action clears band and flags', () => {
    const next = withRoleEffect(byId('ombra'), 'PASSIVE_INFO');
    assert.equal(next.wakeSchedule.resolutionBand, undefined);
    assert.equal(next.isLethal, undefined);
  });

  it('an effect that does not fit the action falls back to the default', () => {
    const next = withRoleEffect(byId('oracolo'), 'SINGLE_TARGET', 'INSPECT_ROLE');
    assert.equal(roleEffect(next), 'PROTECT');
  });
});
