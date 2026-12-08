/**
 * @fileoverview Socket.io event handlers for Nocturna.
 *
 * Each handler validates the payload shape and authority (host / master /
 * actor), mutates the in-memory room via the FSM, then broadcasts a
 * *per-socket* sanitised view. The broadcast helper never emits a single
 * shared GameState object.
 *
 * Every handler runs inside {@link safeOn}: a malformed payload or a bug in
 * one handler answers `{ ok: false }` instead of crashing the process.
 */

import type { Server, Socket } from 'socket.io';
import {
  fail,
  sanitizeRoleDeck,
  sanitizeSettingsPatch,
  viewForPlayer,
  type AckError,
  type ClientToServerEvents,
  type GameState,
  type InterServerEvents,
  type PlayerId,
  type RoomSettings,
  type ServerToClientEvents,
  type SocketData,
} from '@nocturna/shared';
import {
  bindSocket,
  createRoom,
  getRoom,
  joinRoom,
  lookupSession,
  markDisconnected,
  removePlayer,
} from './roomManager.js';
import {
  beginFirstNight,
  castTribunalVote,
  configureFsmIO,
  masterCancelAction,
  masterForceAdvance,
  masterSetPaused,
  masterSetPhase,
  rematch,
  startGame,
  submitNightAction,
} from './gameFsm.js';
import { asBoolean, asLooseString, asObject, asString, oneOf } from './payload.js';

export type NocturnaServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export type NocturnaSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

type Ack = (response: unknown) => void;
type Handler = (payload: unknown, ack: Ack) => void;

const INVALID = fail('invalidPayload');

/**
 * Registers `handler` for `event` with error isolation: the payload is
 * untyped until validated, a missing / non-function ack is tolerated, an
 * ack-only emit (`emit(event, cb)`) is understood, and any throw is logged
 * and answered with `internal` instead of escaping to the process.
 */
function safeOn(
  socket: NocturnaSocket,
  event: keyof ClientToServerEvents | 'disconnect',
  handler: Handler,
): void {
  const raw = socket as unknown as {
    on(name: string, listener: (...args: unknown[]) => void): void;
  };
  raw.on(event, (...args: unknown[]) => {
    let payload = args[0];
    let rawAck = args[1];
    if (typeof payload === 'function' && rawAck === undefined) {
      rawAck = payload;
      payload = undefined;
    }
    let replied = false;
    const ack: Ack = (response) => {
      if (replied || typeof rawAck !== 'function') return;
      replied = true;
      try {
        (rawAck as Ack)(response);
      } catch {
        // A throwing client ack must not affect the server.
      }
    };
    try {
      handler(payload, ack);
    } catch (err) {
      console.error(`[nocturna] handler "${event}" failed`, err);
      ack(fail('internal'));
    }
  });
}

/**
 * Emits the correct view to every connected member of a room, or only to
 * `onlyPlayerIds` (plus Masters) when given.
 */
export function broadcastRoomState(
  io: NocturnaServer,
  roomId: string,
  onlyPlayerIds?: PlayerId[],
): void {
  const room = getRoom(roomId);
  if (!room) return;
  for (const player of room.players.values()) {
    if (!player.socketId) continue;
    if (onlyPlayerIds && !player.isMaster && !onlyPlayerIds.includes(player.id)) {
      continue;
    }
    try {
      const view = viewForPlayer(room, player.id);
      io.to(player.socketId).emit('sync:state', view);
    } catch (err) {
      console.error(`[nocturna] view for ${player.id} failed`, err);
    }
  }
}

function applySettingsPatch(room: GameState, patch: Partial<RoomSettings>): void {
  room.settings = { ...room.settings, ...patch };
  if (room.settings.moderatorMode === 'AUTOMATED') {
    for (const p of room.players.values()) p.isMaster = false;
  } else {
    // Default Master = Host if none designated.
    const hasMaster = [...room.players.values()].some((p) => p.isMaster);
    if (!hasMaster) {
      const host = room.players.get(room.hostPlayerId);
      if (host) host.isMaster = true;
    }
  }
}

export function registerSocketHandlers(io: NocturnaServer): void {
  configureFsmIO({
    broadcast: (roomId) => broadcastRoomState(io, roomId),
    broadcastTo: (roomId, ids) => broadcastRoomState(io, roomId, ids),
    haptic: (roomId, seq, pattern) => {
      io.to(roomId).emit('night:hapticPulse', { seq, pattern });
    },
  });

  io.on('connection', (socket: NocturnaSocket) => {
    const attach = (roomId: string, playerId: PlayerId, sessionToken: string) => {
      socket.data.playerId = playerId;
      socket.data.roomId = roomId;
      socket.data.sessionToken = sessionToken;
      void socket.join(roomId);
    };

    safeOn(socket, 'room:create', (payload, ack) => {
      const p = asObject(payload);
      const displayName = asLooseString(p?.displayName, 200);
      if (!p || displayName === null) return ack(INVALID);
      const { room, host } = createRoom({
        displayName,
        settings: p.settings,
        roleDeck: p.roleDeck,
      });
      host.socketId = socket.id;
      attach(room.roomId, host.id, host.sessionToken);
      ack({
        ok: true,
        roomId: room.roomId,
        playerId: host.id,
        sessionToken: host.sessionToken,
      });
      broadcastRoomState(io, room.roomId);
    });

    safeOn(socket, 'room:join', (payload, ack) => {
      const p = asObject(payload);
      const roomId = asString(p?.roomId, 16);
      const displayName = asLooseString(p?.displayName, 200);
      const sessionToken =
        p?.sessionToken === undefined || p?.sessionToken === null
          ? undefined
          : asString(p.sessionToken, 64);
      if (!p || !roomId || displayName === null || sessionToken === null) {
        return ack(INVALID);
      }
      const result = joinRoom({ roomId, displayName, sessionToken });
      if ('error' in result) return ack(result);
      const { room, player } = result;
      player.socketId = socket.id;
      attach(room.roomId, player.id, player.sessionToken);
      ack({
        ok: true,
        roomId: room.roomId,
        playerId: player.id,
        sessionToken: player.sessionToken,
        queued: !!player.isQueued,
      });
      broadcastRoomState(io, room.roomId);
    });

    safeOn(socket, 'session:rebind', (payload, ack) => {
      const p = asObject(payload);
      const roomId = asString(p?.roomId, 16);
      const sessionToken = asString(p?.sessionToken, 64);
      if (!roomId || !sessionToken) return ack(INVALID);
      const lookup = lookupSession(sessionToken);
      if (!lookup || lookup.roomId !== roomId) return ack(fail('invalidSession'));
      const player = bindSocket(lookup.roomId, lookup.playerId, socket.id);
      if (!player) return ack(fail('playerNotFound'));
      attach(lookup.roomId, player.id, player.sessionToken);
      ack({ ok: true });
      broadcastRoomState(io, lookup.roomId);
    });

    safeOn(socket, 'lobby:updateSettings', (payload, ack) => {
      const settings = asObject(asObject(payload)?.settings);
      if (!settings) return ack(INVALID);
      const room = requireHost(socket);
      if ('error' in room) return ack(room);
      if (room.phase !== 'LOBBY') return ack(fail('lobbyOnly'));
      applySettingsPatch(room, sanitizeSettingsPatch(settings));
      broadcastRoomState(io, room.roomId);
      ack({ ok: true });
    });

    safeOn(socket, 'lobby:updateDeck', (payload, ack) => {
      const roleDeck = asObject(payload)?.roleDeck;
      if (!Array.isArray(roleDeck)) return ack(INVALID);
      const room = requireHost(socket);
      if ('error' in room) return ack(room);
      if (room.phase !== 'LOBBY') return ack(fail('lobbyOnly'));
      room.roleDeck = sanitizeRoleDeck(roleDeck);
      broadcastRoomState(io, room.roomId);
      ack({ ok: true });
    });

    safeOn(socket, 'lobby:setMaster', (payload, ack) => {
      const p = asObject(payload);
      if (!p) return ack(INVALID);
      let playerId: string | null = null;
      if (p.playerId !== null && p.playerId !== undefined) {
        playerId = asString(p.playerId, 64);
        if (!playerId) return ack(INVALID);
      }
      const room = requireHost(socket);
      if ('error' in room) return ack(room);
      if (room.phase !== 'LOBBY') return ack(fail('lobbyOnly'));
      if (room.settings.moderatorMode !== 'ASSISTED') return ack(fail('assistedOnly'));
      const target = playerId
        ? room.players.get(playerId)
        : room.players.get(room.hostPlayerId);
      if (!target) return ack(fail('playerNotFound'));
      for (const pl of room.players.values()) pl.isMaster = false;
      target.isMaster = true;
      broadcastRoomState(io, room.roomId);
      ack({ ok: true });
    });

    safeOn(socket, 'lobby:importPreset', (payload, ack) => {
      const preset = asObject(asObject(payload)?.preset);
      if (!preset) return ack(INVALID);
      const room = requireHost(socket);
      if ('error' in room) return ack(room);
      if (room.phase !== 'LOBBY') return ack(fail('lobbyOnly'));
      if (!Array.isArray(preset.roles) || preset.roles.length === 0) {
        return ack(fail('invalidPreset'));
      }
      room.roleDeck = sanitizeRoleDeck(preset.roles);
      if (preset.settings !== undefined) {
        applySettingsPatch(room, sanitizeSettingsPatch(preset.settings));
      }
      broadcastRoomState(io, room.roomId);
      ack({ ok: true });
    });

    safeOn(socket, 'game:start', (_payload, ack) => {
      const room = requireHost(socket);
      if ('error' in room) return ack(room);
      ack(startGame(room));
    });

    safeOn(socket, 'game:beginNight', (_payload, ack) => {
      const room = requireHostOrMaster(socket);
      if ('error' in room) return ack(room);
      ack(beginFirstNight(room));
    });

    safeOn(socket, 'night:submitAction', (payload, ack) => {
      const p = asObject(payload);
      const turnId = asString(p?.turnId, 128);
      const rawTarget = p?.targetPlayerId;
      const targetPlayerId =
        rawTarget === undefined || rawTarget === null ? null : asString(rawTarget, 64);
      const confirm = p?.confirm === undefined ? undefined : asBoolean(p.confirm);
      if (
        !turnId ||
        (rawTarget !== undefined && rawTarget !== null && !targetPlayerId) ||
        confirm === null
      ) {
        return ack(INVALID);
      }
      const room = requireActivePlayer(socket);
      if ('error' in room) return ack(room);
      ack(
        submitNightAction(room, socket.data.playerId!, {
          turnId,
          targetPlayerId,
          confirm,
        }),
      );
    });

    safeOn(socket, 'master:forceAdvance', (_payload, ack) => {
      const room = requireMaster(socket);
      if ('error' in room) return ack(room);
      ack(masterForceAdvance(room));
    });

    safeOn(socket, 'master:setPaused', (payload, ack) => {
      const paused = asBoolean(asObject(payload)?.paused);
      if (paused === null) return ack(INVALID);
      const room = requireMaster(socket);
      if ('error' in room) return ack(room);
      ack(masterSetPaused(room, paused));
    });

    safeOn(socket, 'master:cancelAction', (payload, ack) => {
      const actionId = asString(asObject(payload)?.actionId, 256);
      if (!actionId) return ack(INVALID);
      const room = requireMaster(socket);
      if ('error' in room) return ack(room);
      ack(masterCancelAction(room, actionId));
    });

    safeOn(socket, 'master:setPhase', (payload, ack) => {
      const phase = oneOf(asObject(payload)?.phase, [
        'DISCUSSION',
        'TRIBUNAL',
        'NIGHT',
      ] as const);
      if (!phase) return ack(INVALID);
      const room = requireMaster(socket);
      if ('error' in room) return ack(room);
      ack(masterSetPhase(room, phase));
    });

    safeOn(socket, 'tribunal:vote', (payload, ack) => {
      const target = asString(asObject(payload)?.targetPlayerId, 64);
      if (!target) return ack(INVALID);
      const room = requireActivePlayer(socket);
      if ('error' in room) return ack(room);
      ack(castTribunalVote(room, socket.data.playerId!, target));
    });

    safeOn(socket, 'game:rematch', (_payload, ack) => {
      const room = requireHost(socket);
      if ('error' in room) return ack(room);
      rematch(room);
      ack({ ok: true });
    });

    safeOn(socket, 'room:leave', (_payload, ack) => {
      const roomId = socket.data.roomId;
      const playerId = socket.data.playerId;
      const room = roomId ? getRoom(roomId) : undefined;
      const player = playerId ? room?.players.get(playerId) : undefined;
      if (room && player) {
        if (!player.isHost && (room.phase === 'LOBBY' || player.isQueued)) {
          removePlayer(room, player.id);
        } else {
          player.isConnected = false;
          player.socketId = null;
        }
        broadcastRoomState(io, room.roomId);
      }
      if (roomId) void socket.leave(roomId);
      socket.data = {};
      ack({ ok: true });
    });

    safeOn(socket, 'disconnect', () => {
      const info = markDisconnected(socket.id);
      if (info) broadcastRoomState(io, info.roomId);
    });
  });
}

function requirePlayer(socket: NocturnaSocket): GameState | AckError {
  const roomId = socket.data.roomId;
  const playerId = socket.data.playerId;
  if (!roomId || !playerId) return fail('notAuthenticated');
  const room = getRoom(roomId);
  if (!room || !room.players.has(playerId)) return fail('invalidRoom');
  return room;
}

/** A player who takes part in the running match (not queued). */
function requireActivePlayer(socket: NocturnaSocket): GameState | AckError {
  const room = requirePlayer(socket);
  if ('error' in room) return room;
  if (room.players.get(socket.data.playerId!)?.isQueued) return fail('queued');
  return room;
}

function requireHost(socket: NocturnaSocket): GameState | AckError {
  const room = requirePlayer(socket);
  if ('error' in room) return room;
  const player = room.players.get(socket.data.playerId!);
  if (!player?.isHost) return fail('hostOnly');
  return room;
}

function requireMaster(socket: NocturnaSocket): GameState | AckError {
  const room = requirePlayer(socket);
  if ('error' in room) return room;
  const player = room.players.get(socket.data.playerId!);
  if (!player?.isMaster || room.settings.moderatorMode !== 'ASSISTED') {
    return fail('masterOnly');
  }
  return room;
}

function requireHostOrMaster(socket: NocturnaSocket): GameState | AckError {
  const room = requirePlayer(socket);
  if ('error' in room) return room;
  const player = room.players.get(socket.data.playerId!);
  if (player?.isHost || player?.isMaster) return room;
  return fail('permissionDenied');
}
