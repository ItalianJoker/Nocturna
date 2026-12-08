/**
 * @fileoverview Server-authoritative finite state machine for Nocturna.
 *
 * All phase transitions, timers, night resolution, tribunal tallies, and win
 * checks live here. Clients render `phaseEndsAt` countdowns but never decide
 * outcomes. AUTOMATED mode advances on masked timers; ASSISTED mode waits for
 * Master commands (with optional timers as guidance).
 */

import {
  buildNightTurnQueue,
  evaluateWinConditions,
  fail,
  resolveNightActions,
  tallyFactionVotes,
  type AckError,
  type AckResult,
  type GamePhase,
  type GameState,
  type PendingAction,
  type PlayerId,
  type ScheduledTurn,
} from '@nocturna/shared';
import {
  clearRoomTimer,
  dealRoles,
  getRoom,
  pauseRoomTimer,
  resetForRematch,
  resumeRoomTimer,
  setRoomTimer,
} from './roomManager.js';

/** Pattern broadcast on universal haptic pulses (ms on/off). */
export const HAPTIC_PATTERN = [70, 50, 70];

export type BroadcastFn = (roomId: string) => void;
/** Sends fresh views only to the listed players plus any Master. */
export type BroadcastToFn = (roomId: string, playerIds: PlayerId[]) => void;
export type HapticFn = (roomId: string, seq: number, pattern: number[]) => void;

let broadcastAll: BroadcastFn = () => undefined;
let broadcastTo: BroadcastToFn = () => undefined;
let emitHaptic: HapticFn = () => undefined;

/**
 * Wires IO side-effects without importing the Socket.io instance into this
 * module (keeps the FSM unit-testable).
 */
export function configureFsmIO(args: {
  broadcast: BroadcastFn;
  broadcastTo?: BroadcastToFn;
  haptic: HapticFn;
}): void {
  broadcastAll = args.broadcast;
  broadcastTo = args.broadcastTo ?? ((roomId) => args.broadcast(roomId));
  emitHaptic = args.haptic;
}

/** Players who vote and count in the current match. */
function voters(room: GameState) {
  return [...room.players.values()].filter(
    (p) => p.isAlive && !p.isMaster && !p.isQueued,
  );
}

function bumpHaptic(room: GameState): void {
  if (room.settings.hapticPolicy !== 'UNIVERSAL_HEARTBEAT') return;
  room.hapticPulseSeq += 1;
  emitHaptic(room.roomId, room.hapticPulseSeq, HAPTIC_PATTERN);
}

/** Soft timers run `duration × multiplier` in ASSISTED mode. */
function softDuration(room: GameState, ms: number): number {
  if (room.settings.moderatorMode !== 'ASSISTED') return ms;
  return ms * Math.max(1, room.settings.assistedTimerMultiplier || 2);
}

/**
 * Starts the timed segment of the current phase. `phaseEndsAt` always
 * matches the real timer, and every new segment starts unpaused.
 */
function schedulePhaseTimer(
  room: GameState,
  ms: number,
  phase: GamePhase,
  onExpire: (room: GameState) => void,
): void {
  room.isPaused = false;
  room.phaseEndsAt = Date.now() + ms;
  setRoomTimer(room.roomId, ms, () => {
    const current = getRoom(room.roomId);
    if (!current || current.phase !== phase || current.isPaused) return;
    onExpire(current);
  });
}

/**
 * Host kicks off role distribution after lobby configuration.
 */
export function startGame(room: GameState): AckResult {
  if (room.phase !== 'LOBBY') return fail('notInLobby');
  if (room.settings.moderatorMode === 'ASSISTED') {
    const masters = [...room.players.values()].filter((p) => p.isMaster);
    if (masters.length !== 1) return fail('needOneMaster');
  } else {
    // AUTOMATED: nobody is Master.
    for (const p of room.players.values()) p.isMaster = false;
  }
  const deal = dealRoles(room);
  if (!deal.ok) return deal;
  room.phase = 'ROLE_REVEAL';
  room.phaseEndsAt = null;
  broadcastAll(room.roomId);
  return { ok: true };
}

/**
 * Transitions ROLE_REVEAL → first NIGHT.
 */
export function beginFirstNight(room: GameState): AckResult {
  if (room.phase !== 'ROLE_REVEAL') return fail('rolesNotDealt');
  room.nightNumber = 1;
  room.dayNumber = 0;
  enterNight(room);
  return { ok: true };
}

function enterNight(room: GameState): void {
  clearRoomTimer(room.roomId);
  room.phase = 'NIGHT';
  room.pendingActions = [];
  room.pendingInvestigations.clear();
  room.dawnVictims = [];
  room.dawnSaved = [];
  room.tribunalVotes.clear();
  room.runoffCandidates = null;
  room.isPaused = false;

  const queue = buildNightTurnQueue(
    room.roleDeck,
    [...room.players.values()],
    room.nightNumber,
  );
  room.nightQueue = queue;
  room.currentTurnIndex = 0;

  if (queue.length === 0) {
    // No wakes tonight — resolve empty and go to dawn.
    finishNight(room);
    return;
  }

  startCurrentNightTurn(room);
}

function startCurrentNightTurn(room: GameState): void {
  const turn = room.nightQueue[room.currentTurnIndex];
  if (!turn) {
    finishNight(room);
    return;
  }

  // Ensure a faction-vote stub exists so live tallies can accumulate.
  if (turn.actionType === 'FACTION_VOTE') {
    const existing = room.pendingActions.find(
      (a) =>
        a.nightNumber === room.nightNumber &&
        a.actionType === 'FACTION_VOTE' &&
        a.actorRoleId === turn.roleId,
    );
    if (!existing) {
      room.pendingActions.push({
        id: `pending-${turn.turnId}`,
        nightNumber: room.nightNumber,
        actorPlayerId: turn.actorPlayerIds[0] ?? 'faction',
        actorRoleId: turn.roleId,
        actionType: 'FACTION_VOTE',
        resolutionBand: turn.resolutionBand ?? 'ATTACK',
        priority: turn.priority,
        targetPlayerId: null,
        factionVotes: {},
        submittedAt: Date.now(),
        isNullAction: true, // becomes false once at least one vote lands
      });
    }
  }

  bumpHaptic(room);

  const duration = turn.durationMs || room.settings.defaultNightTurnDurationMs;
  schedulePhaseTimer(room, softDuration(room, duration), 'NIGHT', (current) =>
    advanceNightTurn(current, { reason: 'timer' }),
  );

  broadcastAll(room.roomId);
}

/**
 * Records a null action for actors who have not submitted when a turn ends.
 */
function fillNullActions(room: GameState, turn: ScheduledTurn): void {
  if (turn.actionType === 'NONE') return;
  if (turn.actionType === 'FACTION_VOTE') {
    const stub = room.pendingActions.find(
      (a) =>
        a.nightNumber === room.nightNumber &&
        a.actionType === 'FACTION_VOTE' &&
        a.actorRoleId === turn.roleId,
    );
    if (stub && Object.keys(stub.factionVotes ?? {}).length > 0) {
      stub.isNullAction = false;
      stub.targetPlayerId = tallyFactionVotes(stub.factionVotes);
    }
    return;
  }
  if (turn.actionType === 'PASSIVE_INFO') {
    for (const actorId of turn.actorPlayerIds) {
      const already = room.pendingActions.some(
        (a) =>
          a.nightNumber === room.nightNumber &&
          a.actorPlayerId === actorId &&
          a.actorRoleId === turn.roleId,
      );
      if (already) continue;
      room.pendingActions.push({
        id: `null-${turn.turnId}-${actorId}`,
        nightNumber: room.nightNumber,
        actorPlayerId: actorId,
        actorRoleId: turn.roleId,
        actionType: 'PASSIVE_INFO',
        resolutionBand: turn.resolutionBand ?? 'DELAYED',
        priority: turn.priority,
        targetPlayerId: null,
        submittedAt: Date.now(),
        isNullAction: true,
      });
    }
    return;
  }

  for (const actorId of turn.actorPlayerIds) {
    const already = room.pendingActions.some(
      (a) =>
        a.nightNumber === room.nightNumber &&
        a.actorPlayerId === actorId &&
        !a.isNullAction,
    );
    if (already) continue;
    room.pendingActions.push({
      id: `null-${turn.turnId}-${actorId}`,
      nightNumber: room.nightNumber,
      actorPlayerId: actorId,
      actorRoleId: turn.roleId,
      actionType: turn.actionType,
      resolutionBand: turn.resolutionBand ?? 'DELAYED',
      priority: turn.priority,
      targetPlayerId: null,
      submittedAt: Date.now(),
      isNullAction: true,
    });
  }
}

/**
 * Advances to the next night micro-turn, or finishes the night.
 * In AUTOMATED mode we always wait for the masking timer — callers that
 * receive an early player submit must NOT call this until the timer fires
 * (except Master force-advance).
 */
export function advanceNightTurn(
  room: GameState,
  _meta: { reason: 'timer' | 'master' | 'all_submitted' },
): void {
  if (room.phase !== 'NIGHT') return;
  const turn = room.nightQueue[room.currentTurnIndex];
  if (turn) fillNullActions(room, turn);

  room.currentTurnIndex += 1;
  if (room.currentTurnIndex >= room.nightQueue.length) {
    finishNight(room);
    return;
  }
  startCurrentNightTurn(room);
}

function isValidNightTarget(room: GameState, targetId: unknown): targetId is PlayerId {
  if (typeof targetId !== 'string') return false;
  const t = room.players.get(targetId);
  return !!t && t.isAlive && !t.isMaster && !t.isQueued;
}

/**
 * Player action submission during a night micro-turn.
 * Does not end the turn early in AUTOMATED mode (timing-attack prevention).
 * Only the turn's actors (and the Master) receive a refreshed view, so
 * sleepers get no sync burst when someone taps Confirm.
 */
export function submitNightAction(
  room: GameState,
  playerId: PlayerId,
  payload: {
    turnId: string;
    targetPlayerId?: PlayerId | null;
    confirm?: boolean;
  },
): AckResult {
  if (room.phase !== 'NIGHT') return fail('notNight');
  const turn = room.nightQueue[room.currentTurnIndex];
  if (!turn || turn.turnId !== payload.turnId) return fail('invalidTurn');
  if (!turn.actorPlayerIds.includes(playerId)) return fail('notAwake');
  const player = room.players.get(playerId);
  if (!player?.isAlive) return fail('eliminated');

  if (turn.actionType === 'FACTION_VOTE') {
    const target = payload.targetPlayerId;
    if (!isValidNightTarget(room, target)) return fail('invalidTarget');
    let stub = room.pendingActions.find(
      (a) =>
        a.nightNumber === room.nightNumber &&
        a.actionType === 'FACTION_VOTE' &&
        a.actorRoleId === turn.roleId,
    );
    if (!stub) {
      stub = {
        id: `pending-${turn.turnId}`,
        nightNumber: room.nightNumber,
        actorPlayerId: playerId,
        actorRoleId: turn.roleId,
        actionType: 'FACTION_VOTE',
        resolutionBand: turn.resolutionBand ?? 'ATTACK',
        priority: turn.priority,
        targetPlayerId: null,
        factionVotes: {},
        submittedAt: Date.now(),
        isNullAction: false,
      };
      room.pendingActions.push(stub);
    }
    stub.factionVotes = { ...(stub.factionVotes ?? {}), [playerId]: target };
    stub.isNullAction = false;
    stub.targetPlayerId = tallyFactionVotes(stub.factionVotes);
    stub.submittedAt = Date.now();
    broadcastTo(room.roomId, turn.actorPlayerIds);
    return { ok: true };
  }

  if (turn.actionType === 'PASSIVE_INFO') {
    room.pendingActions = room.pendingActions.filter(
      (a) =>
        !(
          a.nightNumber === room.nightNumber &&
          a.actorPlayerId === playerId &&
          a.actorRoleId === turn.roleId
        ),
    );
    room.pendingActions.push({
      id: `act-${turn.turnId}-${playerId}`,
      nightNumber: room.nightNumber,
      actorPlayerId: playerId,
      actorRoleId: turn.roleId,
      actionType: 'PASSIVE_INFO',
      resolutionBand: turn.resolutionBand ?? 'DELAYED',
      priority: turn.priority,
      targetPlayerId: null,
      submittedAt: Date.now(),
      isNullAction: false,
    });
    broadcastTo(room.roomId, turn.actorPlayerIds);
    return { ok: true };
  }

  const targetId = payload.targetPlayerId ?? null;
  if (
    (turn.actionType === 'SINGLE_TARGET' ||
      turn.actionType === 'INSPECT_TARGET') &&
    !isValidNightTarget(room, targetId)
  ) {
    return fail('invalidTarget');
  }

  room.pendingActions = room.pendingActions.filter(
    (a) =>
      !(
        a.nightNumber === room.nightNumber &&
        a.actorPlayerId === playerId &&
        a.actorRoleId === turn.roleId
      ),
  );

  const action: PendingAction = {
    id: `act-${turn.turnId}-${playerId}`,
    nightNumber: room.nightNumber,
    actorPlayerId: playerId,
    actorRoleId: turn.roleId,
    actionType: turn.actionType,
    resolutionBand: turn.resolutionBand ?? 'DELAYED',
    priority: turn.priority,
    targetPlayerId: targetId,
    submittedAt: Date.now(),
    isNullAction: false,
  };
  room.pendingActions.push(action);
  broadcastTo(room.roomId, turn.actorPlayerIds);
  return { ok: true };
}

function finishNight(room: GameState): void {
  clearRoomTimer(room.roomId);
  const result = resolveNightActions(
    room.pendingActions,
    [...room.players.values()],
    room.roleDeck,
  );

  // Apply mutated players back into the map.
  for (const p of result.players) {
    room.players.set(p.id, p);
  }
  room.dawnVictims = result.eliminatedPlayerIds;
  room.dawnSaved = result.savedPlayerIds;
  room.actionLog.push(...result.logs);
  room.pendingInvestigations.clear();
  for (const { actorPlayerId, ...inv } of result.investigationResults) {
    room.pendingInvestigations.set(actorPlayerId, inv);
  }

  room.phase = 'DAWN';
  room.dayNumber = room.nightNumber;
  room.nightQueue = [];
  room.currentTurnIndex = 0;

  const win = evaluateWinConditions(
    [...room.players.values()],
    room.roleDeck,
  );
  if (win.terminal) {
    endGame(room, win);
    return;
  }

  const dawnMs = Math.max(1_000, room.settings.dawnDurationMs || 8_000);
  schedulePhaseTimer(room, softDuration(room, dawnMs), 'DAWN', enterDiscussion);
  broadcastAll(room.roomId);
}

function endGame(
  room: GameState,
  win: ReturnType<typeof evaluateWinConditions>,
): void {
  clearRoomTimer(room.roomId);
  room.phase = 'ENDED';
  room.phaseEndsAt = null;
  room.isPaused = false;
  room.winningFaction = win.winningFaction;
  room.winningPlayerIds = win.winningPlayerIds;
  broadcastAll(room.roomId);
}

export function enterDiscussion(room: GameState): void {
  clearRoomTimer(room.roomId);
  room.phase = 'DISCUSSION';
  schedulePhaseTimer(
    room,
    softDuration(room, room.settings.discussionDurationMs),
    'DISCUSSION',
    enterTribunal,
  );
  broadcastAll(room.roomId);
}

function openTribunalVoting(room: GameState): void {
  room.phase = 'TRIBUNAL';
  room.tribunalVotes.clear();
  schedulePhaseTimer(
    room,
    softDuration(room, room.settings.tribunalDurationMs),
    'TRIBUNAL',
    resolveTribunal,
  );
}

export function enterTribunal(room: GameState): void {
  clearRoomTimer(room.roomId);
  room.runoffCandidates = null;
  openTribunalVoting(room);
  broadcastAll(room.roomId);
}

/**
 * Records a tribunal vote. Votes are only accepted while the TRIBUNAL is
 * open: once the tally starts (BALLOT reveal) the ballot is frozen.
 */
export function castTribunalVote(
  room: GameState,
  voterId: PlayerId,
  target: PlayerId | 'ABSTAIN',
): AckResult {
  if (room.phase !== 'TRIBUNAL') return fail('tribunalClosed');
  const voter = room.players.get(voterId);
  if (voter?.isQueued) return fail('queued');
  if (!voter || !voter.isAlive || voter.isMaster) return fail('cannotVote');
  if (target !== 'ABSTAIN') {
    const t = room.players.get(target);
    if (!t?.isAlive || t.isMaster || t.isQueued) return fail('invalidTarget');
    if (room.runoffCandidates && !room.runoffCandidates.includes(target)) {
      return fail('targetNotInRunoff');
    }
  }
  room.tribunalVotes.set(voterId, target);
  broadcastAll(room.roomId);

  // Early resolve when everyone alive has voted.
  if (voters(room).every((p) => room.tribunalVotes.has(p.id))) {
    resolveTribunal(room);
  }
  return { ok: true };
}

/**
 * Tallies the open ballot exactly once: the phase moves to BALLOT before any
 * other event can run, so repeated calls for the same ballot are no-ops.
 */
function resolveTribunal(room: GameState): void {
  if (room.phase !== 'TRIBUNAL') return;
  clearRoomTimer(room.roomId);

  const tallies = new Map<string, number>();
  for (const vote of room.tribunalVotes.values()) {
    tallies.set(vote, (tallies.get(vote) ?? 0) + 1);
  }
  tallies.delete('ABSTAIN');

  let bestCount = 0;
  let leaders: string[] = [];
  for (const [id, count] of tallies) {
    if (count > bestCount) {
      bestCount = count;
      leaders = [id];
    } else if (count === bestCount) {
      leaders.push(id);
    }
  }

  room.phase = 'BALLOT';
  room.isPaused = false;
  const ballotMs = Math.max(1_000, room.settings.ballotRevealDurationMs || 5_000);
  room.phaseEndsAt = Date.now() + ballotMs;
  broadcastAll(room.roomId);

  const finish = () => {
    const current = getRoom(room.roomId);
    if (!current || current.phase !== 'BALLOT') return;

    if (leaders.length === 1 && bestCount > 0) {
      const eliminated = current.players.get(leaders[0]!);
      if (eliminated) eliminated.isAlive = false;
    } else if (leaders.length > 1 && bestCount > 0) {
      if (
        current.settings.tieBreakPolicy === 'RUNOFF' &&
        !current.runoffCandidates
      ) {
        current.runoffCandidates = leaders;
        openTribunalVoting(current);
        broadcastAll(current.roomId);
        return;
      }
      // NO_ELIMINATION or second tie — nobody burns.
    }

    current.runoffCandidates = null;
    const win = evaluateWinConditions(
      [...current.players.values()],
      current.roleDeck,
    );
    if (win.terminal) {
      endGame(current, win);
      return;
    }

    current.nightNumber += 1;
    enterNight(current);
  };

  setRoomTimer(room.roomId, ballotMs, finish);
}

function requireAssisted(room: GameState): AckError | null {
  return room.settings.moderatorMode === 'ASSISTED' ? null : fail('assistedOnly');
}

export function masterForceAdvance(room: GameState): AckResult {
  const denied = requireAssisted(room);
  if (denied) return denied;
  if (room.phase === 'NIGHT') {
    clearRoomTimer(room.roomId);
    advanceNightTurn(room, { reason: 'master' });
    return { ok: true };
  }
  if (room.phase === 'DISCUSSION') {
    enterTribunal(room);
    return { ok: true };
  }
  if (room.phase === 'DAWN') {
    enterDiscussion(room);
    return { ok: true };
  }
  if (room.phase === 'TRIBUNAL') {
    resolveTribunal(room);
    return { ok: true };
  }
  return fail('noAdvance');
}

const PAUSABLE_PHASES: ReadonlySet<GamePhase> = new Set([
  'NIGHT',
  'DAWN',
  'DISCUSSION',
  'TRIBUNAL',
]);

/**
 * Pauses or resumes the running phase timer. Resume continues with the time
 * that was left, and `phaseEndsAt` is restored to match it.
 */
export function masterSetPaused(room: GameState, paused: boolean): AckResult {
  const denied = requireAssisted(room);
  if (denied) return denied;
  if (!PAUSABLE_PHASES.has(room.phase)) return fail('notPausable');
  if (paused === room.isPaused) return { ok: true };
  if (paused) {
    pauseRoomTimer(room.roomId);
    room.isPaused = true;
    room.phaseEndsAt = null;
  } else {
    room.isPaused = false;
    const remaining = resumeRoomTimer(room.roomId);
    room.phaseEndsAt = remaining === null ? null : Date.now() + remaining;
  }
  broadcastAll(room.roomId);
  return { ok: true };
}

export function masterCancelAction(room: GameState, actionId: string): AckResult {
  const denied = requireAssisted(room);
  if (denied) return denied;
  if (room.phase !== 'NIGHT') return fail('phaseNotAllowed');
  const before = room.pendingActions.length;
  room.pendingActions = room.pendingActions.filter((a) => a.id !== actionId);
  if (room.pendingActions.length === before) return fail('actionNotFound');
  broadcastAll(room.roomId);
  return { ok: true };
}

export type MasterPhaseTarget = 'DISCUSSION' | 'TRIBUNAL' | 'NIGHT';

/**
 * Phases each manual Master jump may start from. Anything else (e.g. NIGHT
 * from LOBBY without a deal, or DISCUSSION mid-night) is refused so pending
 * night actions and the deal are never skipped.
 */
export const MASTER_PHASE_SOURCES: Record<MasterPhaseTarget, readonly GamePhase[]> = {
  DISCUSSION: ['DAWN'],
  TRIBUNAL: ['DAWN', 'DISCUSSION'],
  NIGHT: ['ROLE_REVEAL', 'DISCUSSION'],
};

export function masterSetPhase(room: GameState, phase: MasterPhaseTarget): AckResult {
  const denied = requireAssisted(room);
  if (denied) return denied;
  const sources = MASTER_PHASE_SOURCES[phase];
  if (!sources?.includes(room.phase)) return fail('phaseNotAllowed');
  if (phase === 'DISCUSSION') {
    enterDiscussion(room);
    return { ok: true };
  }
  if (phase === 'TRIBUNAL') {
    enterTribunal(room);
    return { ok: true };
  }
  if (room.phase === 'ROLE_REVEAL') return beginFirstNight(room);
  room.nightNumber += 1;
  enterNight(room);
  return { ok: true };
}

export function rematch(room: GameState): void {
  resetForRematch(room);
  broadcastAll(room.roomId);
}
