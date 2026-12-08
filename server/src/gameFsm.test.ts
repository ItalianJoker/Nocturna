/**
 * @fileoverview FSM regression tests: tribunal freeze during the ballot
 * reveal, ASSISTED timers + pause/resume, Master phase guards, deal guards,
 * late-join queue and team wins.
 */
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  deckFromCounts,
  evaluateWinConditions,
  type GameState,
  type RoomSettings,
} from '@nocturna/shared';
import { createRoom, getRoom, joinRoom } from './roomManager.js';
import {
  beginFirstNight,
  castTribunalVote,
  configureFsmIO,
  enterDiscussion,
  enterTribunal,
  masterForceAdvance,
  masterSetPaused,
  masterSetPhase,
  rematch,
  startGame,
  submitNightAction,
} from './gameFsm.js';

// Mock timers everywhere: real phase timers would keep a whole match running.
beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

const broadcasts: Array<{ roomId: string; only?: string[] }> = [];
configureFsmIO({
  broadcast: (roomId) => broadcasts.push({ roomId }),
  broadcastTo: (roomId, only) => broadcasts.push({ roomId, only }),
  haptic: () => undefined,
});

function setupRoom(
  n: number,
  counts: Record<string, number>,
  settings: Partial<RoomSettings> = {},
): GameState {
  const { room } = createRoom({ displayName: 'Host', settings });
  for (let i = 1; i < n; i++) {
    const res = joinRoom({ roomId: room.roomId, displayName: `P${i}` });
    assert.ok(!('error' in res));
  }
  room.roleDeck = deckFromCounts(counts);
  return room;
}

function players(room: GameState) {
  return [...room.players.values()];
}

function byRole(room: GameState, roleId: string) {
  return players(room).filter((p) => p.roleId === roleId);
}

describe('deal guards', () => {
  it('refuses below the minimum player count', () => {
    const room = setupRoom(3, { ombra: 1, cittadino: 2 });
    const res = startGame(room);
    assert.equal(res.ok, false);
    assert.equal(!res.ok && res.error, 'tooFewPlayers');
    assert.equal(room.phase, 'LOBBY');
  });

  it('refuses a deck without Ombre', () => {
    const room = setupRoom(5, { cittadino: 4, guardia: 1 });
    const res = startGame(room);
    assert.equal(!res.ok && res.error, 'noShadowsInDeck');
  });

  it('reports seats / players when there are too few cards', () => {
    const room = setupRoom(6, { ombra: 1, cittadino: 3 });
    const res = startGame(room);
    assert.equal(!res.ok && res.error, 'notEnoughCards');
    assert.deepEqual(!res.ok && res.errorParams, { seats: 4, players: 6 });
  });

  it('trims an over-counted deck without dealing zero Ombre', () => {
    for (let i = 0; i < 50; i++) {
      const room = setupRoom(4, { ombra: 1, guardia: 1, oracolo: 1, cittadino: 3 });
      assert.deepEqual(startGame(room), { ok: true });
      assert.equal(byRole(room, 'ombra').length, 1);
      assert.ok(players(room).every((p) => p.roleId));
    }
  });
});

describe('master:setPhase guards', () => {
  it('refuses NIGHT from LOBBY (no deal, no instant Village win)', () => {
    const room = setupRoom(5, { ombra: 1, cittadino: 4 }, { moderatorMode: 'ASSISTED' });
    const res = masterSetPhase(room, 'NIGHT');
    assert.equal(!res.ok && res.error, 'phaseNotAllowed');
    assert.equal(room.phase, 'LOBBY');
    assert.equal(room.winningFaction, null);
  });

  it('refuses DISCUSSION / TRIBUNAL while night actions are pending', () => {
    const room = setupRoom(5, { ombra: 1, guardia: 1, cittadino: 3 }, {
      moderatorMode: 'ASSISTED',
    });
    // Host is Master in ASSISTED; add a 6th seat so 5 play.
    joinRoom({ roomId: room.roomId, displayName: 'P5' });
    assert.deepEqual(startGame(room), { ok: true });
    assert.deepEqual(masterSetPhase(room, 'NIGHT'), { ok: true });
    assert.equal(room.phase, 'NIGHT');
    assert.equal(!masterSetPhase(room, 'DISCUSSION').ok, true);
    assert.equal(!masterSetPhase(room, 'TRIBUNAL').ok, true);
    assert.equal(room.phase, 'NIGHT');
  });
});

describe('timers', () => {
  function assistedDay(): GameState {
    const room = setupRoom(6, { ombra: 1, cittadino: 4 }, {
      moderatorMode: 'ASSISTED',
      assistedTimerMultiplier: 3,
      discussionDurationMs: 10_000,
      tribunalDurationMs: 10_000,
    });
    assert.deepEqual(startGame(room), { ok: true });
    room.phase = 'DAWN';
    enterDiscussion(room);
    return room;
  }

  it('ASSISTED discussion phaseEndsAt matches the multiplied timer', () => {
    const room = assistedDay();
    assert.equal(room.phaseEndsAt! - Date.now(), 30_000);
    mock.timers.tick(29_999);
    assert.equal(room.phase, 'DISCUSSION');
    mock.timers.tick(1);
    assert.equal(room.phase, 'TRIBUNAL');
    assert.equal(room.phaseEndsAt! - Date.now(), 30_000);
  });

  it('pause freezes the timer and resume continues with the remaining time', () => {
    const room = assistedDay();
    mock.timers.tick(10_000);
    assert.deepEqual(masterSetPaused(room, true), { ok: true });
    assert.equal(room.isPaused, true);
    assert.equal(room.phaseEndsAt, null);

    mock.timers.tick(60_000);
    assert.equal(room.phase, 'DISCUSSION');

    assert.deepEqual(masterSetPaused(room, false), { ok: true });
    assert.equal(room.isPaused, false);
    assert.equal(room.phaseEndsAt! - Date.now(), 20_000);
    mock.timers.tick(19_999);
    assert.equal(room.phase, 'DISCUSSION');
    mock.timers.tick(1);
    assert.equal(room.phase, 'TRIBUNAL');
  });

  it('cannot pause in phases without a timer', () => {
    const room = setupRoom(5, { ombra: 1, cittadino: 4 }, { moderatorMode: 'ASSISTED' });
    const res = masterSetPaused(room, true);
    assert.equal(!res.ok && res.error, 'notPausable');
  });
});

describe('tribunal ballot freeze (H2)', () => {
  it('rejects vote changes during BALLOT and eliminates the original target', () => {
    const room = setupRoom(6, { ombra: 1, cittadino: 5 }, { ballotRevealDurationMs: 5_000 });
    assert.deepEqual(startGame(room), { ok: true });
    const [shadow] = byRole(room, 'ombra');
    const citizens = byRole(room, 'cittadino');
    const original = citizens[0]!;
    const flipped = citizens[1]!;
    room.phase = 'DISCUSSION';
    enterTribunal(room);

    for (const p of players(room)) {
      const target = p.id === original.id ? flipped.id : original.id;
      assert.deepEqual(castTribunalVote(room, p.id, target), { ok: true });
    }
    assert.equal(room.phase, 'BALLOT');

    for (const p of players(room)) {
      const res = castTribunalVote(room, p.id, flipped.id === p.id ? shadow!.id : flipped.id);
      assert.equal(res.ok, false);
      assert.equal(!res.ok && res.error, 'tribunalClosed');
    }

    mock.timers.tick(5_000);
    assert.equal(room.players.get(original.id)!.isAlive, false);
    assert.equal(room.players.get(flipped.id)!.isAlive, true);
  });

  it('a Master force-advance after the tally does not re-tally', () => {
    const room = setupRoom(6, { ombra: 1, cittadino: 4 }, { moderatorMode: 'ASSISTED' });
    assert.deepEqual(startGame(room), { ok: true });
    room.phase = 'DISCUSSION';
    enterTribunal(room);
    assert.deepEqual(masterForceAdvance(room), { ok: true });
    assert.equal(room.phase, 'BALLOT');
    assert.equal(masterForceAdvance(room).ok, false);
    assert.equal(room.phase, 'BALLOT');
  });
});

describe('late join queue', () => {
  it('queues mid-match joiners: no role, no vote, no target, no win math', () => {
    const room = setupRoom(5, { ombra: 1, guardia: 1, cittadino: 3 });
    assert.deepEqual(startGame(room), { ok: true });
    const res = joinRoom({ roomId: room.roomId, displayName: 'Late' });
    assert.ok(!('error' in res));
    const late = res.player;
    assert.equal(late.isQueued, true);
    assert.equal(late.roleId, null);
    assert.equal(late.isAlive, false);

    beginFirstNight(room);
    assert.equal(room.phase, 'NIGHT');
    assert.ok(room.nightQueue.every((t) => !t.actorPlayerIds.includes(late.id)));
    const guardTurn = room.nightQueue.find((t) => t.roleId === 'guardia')!;
    const guard = byRole(room, 'guardia')[0]!;
    room.currentTurnIndex = room.nightQueue.indexOf(guardTurn);
    const target = submitNightAction(room, guard.id, {
      turnId: guardTurn.turnId,
      targetPlayerId: late.id,
    });
    assert.equal(!target.ok && target.error, 'invalidTarget');

    room.phase = 'DISCUSSION';
    enterTribunal(room);
    const vote = castTribunalVote(room, late.id, guard.id);
    assert.equal(!vote.ok && vote.error, 'queued');
    const voteFor = castTribunalVote(room, guard.id, late.id);
    assert.equal(!voteFor.ok && voteFor.error, 'invalidTarget');

    // Everyone in play votes → resolves without waiting for the queued player.
    for (const p of players(room).filter((x) => !x.isQueued)) {
      castTribunalVote(room, p.id, 'ABSTAIN');
    }
    assert.equal(room.phase, 'BALLOT');

    const win = evaluateWinConditions(players(room), room.roleDeck);
    assert.ok(!win.winningPlayerIds.includes(late.id));
  });

  it('a queued player joins the next match after rematch', () => {
    const room = setupRoom(4, { ombra: 1, cittadino: 3 });
    assert.deepEqual(startGame(room), { ok: true });
    const res = joinRoom({ roomId: room.roomId, displayName: 'Late' });
    assert.ok(!('error' in res));
    rematch(room);
    const late = room.players.get(res.player.id)!;
    assert.equal(late.isQueued, undefined);
    assert.equal(late.isAlive, true);
    room.roleDeck = deckFromCounts({ ombra: 1, cittadino: 4 });
    assert.deepEqual(startGame(room), { ok: true });
    assert.ok(late.roleId);
  });
});

describe('night broadcasts (anti-leak)', () => {
  it('a night submit only refreshes that turn’s actors', () => {
    const room = setupRoom(5, { ombra: 1, guardia: 1, cittadino: 3 });
    assert.deepEqual(startGame(room), { ok: true });
    beginFirstNight(room);
    const turn = room.nightQueue[room.currentTurnIndex]!;
    assert.equal(turn.roleId, 'guardia');
    broadcasts.length = 0;
    const guard = byRole(room, 'guardia')[0]!;
    const target = byRole(room, 'cittadino')[0]!;
    assert.deepEqual(
      submitNightAction(room, guard.id, { turnId: turn.turnId, targetPlayerId: target.id }),
      { ok: true },
    );
    assert.deepEqual(broadcasts, [{ roomId: room.roomId, only: [guard.id] }]);
  });
});

describe('team wins end-to-end', () => {
  it('a fallen Oracolo is listed among Village winners', () => {
    const room = setupRoom(5, { ombra: 1, oracolo: 1, cittadino: 3 }, {
      ballotRevealDurationMs: 1_000,
    });
    assert.deepEqual(startGame(room), { ok: true });
    const seer = byRole(room, 'oracolo')[0]!;
    const shadow = byRole(room, 'ombra')[0]!;
    seer.isAlive = false;
    room.phase = 'DISCUSSION';
    enterTribunal(room);
    for (const p of players(room).filter((x) => x.isAlive)) {
      castTribunalVote(room, p.id, p.id === shadow.id ? byRole(room, 'cittadino')[0]!.id : shadow.id);
    }
    mock.timers.tick(1_000);
    const ended = getRoom(room.roomId)!;
    assert.equal(ended.phase, 'ENDED');
    assert.equal(ended.winningFaction, 'VILLAGE');
    assert.ok(ended.winningPlayerIds.includes(seer.id));
    assert.ok(!ended.winningPlayerIds.includes(shadow.id));
  });
});
