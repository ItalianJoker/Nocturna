/**
 * @fileoverview Settings whitelist used by lobby edits and preset import.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSettingsPatch } from './settingsValidation.js';

describe('sanitizeSettingsPatch', () => {
  it('drops unknown keys and non-object input', () => {
    assert.deepEqual(sanitizeSettingsPatch(null), {});
    assert.deepEqual(sanitizeSettingsPatch('x'), {});
    assert.deepEqual(sanitizeSettingsPatch([1]), {});
    assert.deepEqual(sanitizeSettingsPatch({ evil: true, allowLateJoin: true }), {});
  });

  it('ignores NaN / negative / empty timers instead of persisting them', () => {
    const out = sanitizeSettingsPatch({
      discussionDurationMs: 'abc',
      tribunalDurationMs: -5,
      dawnDurationMs: '',
      ballotRevealDurationMs: Number.NaN,
    });
    assert.deepEqual(out, {});
  });

  it('clamps timers and multiplier into range', () => {
    const out = sanitizeSettingsPatch({
      discussionDurationMs: 10,
      tribunalDurationMs: 99_999_999,
      assistedTimerMultiplier: 50,
    });
    assert.equal(out.discussionDurationMs, 5_000);
    assert.equal(out.tribunalDurationMs, 3_600_000);
    assert.equal(out.assistedTimerMultiplier, 10);
  });

  it('accepts only legal enums', () => {
    const ok = sanitizeSettingsPatch({
      moderatorMode: 'ASSISTED',
      hapticPolicy: 'UNIVERSAL_HEARTBEAT',
      voteVisibility: 'PUBLIC',
      tieBreakPolicy: 'RUNOFF',
      ambientAudioEnabled: false,
      roomName: 'x'.repeat(200),
    });
    assert.equal(ok.moderatorMode, 'ASSISTED');
    assert.equal(ok.hapticPolicy, 'UNIVERSAL_HEARTBEAT');
    assert.equal(ok.voteVisibility, 'PUBLIC');
    assert.equal(ok.tieBreakPolicy, 'RUNOFF');
    assert.equal(ok.ambientAudioEnabled, false);
    assert.equal(ok.roomName?.length, 64);

    const bad = sanitizeSettingsPatch({
      moderatorMode: 'GOD',
      hapticPolicy: 'TARGETED',
      ambientAudioEnabled: 'yes',
    });
    assert.deepEqual(bad, {});
  });
});
