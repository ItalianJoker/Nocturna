/**
 * @fileoverview In-memory room registry for Nocturna.
 *
 * Persistence is intentionally process-local (`Map<RoomId, GameState>`).
 * This keeps the MVP zero-dependency and makes sensory sync deterministic
 * within a single Node process. Horizontal scale would require an adapter
 * (Redis) for Socket.io + shared room state — out of scope for v1.
 */

import { customAlphabet } from 'nanoid';
import {
  createDefaultPartyDeck,
  DEFAULT_ROOM_SETTINGS,
  fail,
  planDeal,
  sanitizeRoleDeck,
  sanitizeSettingsPatch,
  type AckError,
  type GameState,
  type Player,
  type PlayerId,
  type RoomId,
  type RoomSettings,
  type SessionToken,
} from '@nocturna/shared';

const pinAlphabet = customAlphabet('0123456789', 6);
const tokenAlphabet = customAlphabet(
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  24,
);
const idAlphabet = customAlphabet(
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  12,
);

/** Active rooms keyed by PIN / room id. */
const rooms = new Map<RoomId, GameState>();

/** Reverse index: sessionToken → { roomId, playerId } for fast reconnect. */
const sessions = new Map<
  SessionToken,
  { roomId: RoomId; playerId: PlayerId }
>();

interface RoomTimer {
  handle: NodeJS.Timeout | null;
  fn: () => void;
  endsAt: number;
  /** Remaining ms while paused; null while running. */
  pausedRemainingMs: number | null;
}

/** Phase timers keyed by room (one active timer per room). */
const roomTimers = new Map<RoomId, RoomTimer>();

const MAX_NAME = 24;

export function generateRoomId(): RoomId {
  let id = pinAlphabet();
  // Extremely unlikely collision loop for 6-digit space under casual load.
  while (rooms.has(id)) id = pinAlphabet();
  return id;
}

export function generatePlayerId(): PlayerId {
  return idAlphabet();
}

export function generateSessionToken(): SessionToken {
  return tokenAlphabet();
}

export function getRoom(roomId: RoomId): GameState | undefined {
  return rooms.get(roomId);
}

/**
 * Lists active room IDs. Reserved for admin/GC tooling — currently unused by
 * the socket FSM; keep exported for future Host diagnostics (watchlist).
 */
export function listRoomIds(): RoomId[] {
  return [...rooms.keys()];
}

/**
 * Tears down a room and its session tokens. Safe no-op if room missing.
 */
export function deleteRoom(roomId: RoomId): void {
  const room = rooms.get(roomId);
  if (room) {
    for (const p of room.players.values()) {
      sessions.delete(p.sessionToken);
    }
  }
  clearRoomTimer(roomId);
  rooms.delete(roomId);
}

export function clearRoomTimer(roomId: RoomId): void {
  const t = roomTimers.get(roomId);
  if (t?.handle) clearTimeout(t.handle);
  roomTimers.delete(roomId);
}

/**
 * Schedules the room's single phase timer, replacing any previous one.
 * Exceptions thrown by `fn` are logged and contained so a bad transition can
 * never take the process (and every other room) down.
 */
export function setRoomTimer(
  roomId: RoomId,
  delayMs: number,
  fn: () => void,
): void {
  clearRoomTimer(roomId);
  const token = idAlphabet();
  const room = rooms.get(roomId);
  if (room) room.timerToken = token;
  const ms = Math.max(0, Number.isFinite(delayMs) ? delayMs : 0);
  const entry: RoomTimer = {
    handle: null,
    fn,
    endsAt: Date.now() + ms,
    pausedRemainingMs: null,
  };
  entry.handle = setTimeout(() => {
    const current = rooms.get(roomId);
    // Ignore stale timers that lost a race against a newer schedule.
    if (!current || current.timerToken !== token) return;
    if (roomTimers.get(roomId) === entry) roomTimers.delete(roomId);
    try {
      fn();
    } catch (err) {
      console.error(`[nocturna] timer error in room ${roomId}`, err);
    }
  }, ms);
  roomTimers.set(roomId, entry);
}

/**
 * Freezes the room timer. Returns the remaining ms, or null when no timer
 * is running.
 */
export function pauseRoomTimer(roomId: RoomId): number | null {
  const t = roomTimers.get(roomId);
  if (!t || t.pausedRemainingMs !== null) return t?.pausedRemainingMs ?? null;
  if (t.handle) clearTimeout(t.handle);
  t.handle = null;
  t.pausedRemainingMs = Math.max(0, t.endsAt - Date.now());
  return t.pausedRemainingMs;
}

/**
 * Restarts a paused timer with its remaining time. Returns the ms scheduled,
 * or null when nothing was paused.
 */
export function resumeRoomTimer(roomId: RoomId): number | null {
  const t = roomTimers.get(roomId);
  if (!t || t.pausedRemainingMs === null) return null;
  const remaining = t.pausedRemainingMs;
  setRoomTimer(roomId, remaining, t.fn);
  return remaining;
}

function cleanName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  return raw.trim().slice(0, MAX_NAME) || fallback;
}

/**
 * Creates a lobby room owned by the Host player.
 */
export function createRoom(args: {
  displayName: unknown;
  settings?: unknown;
  roleDeck?: unknown;
}): { room: GameState; host: Player } {
  const roomId = generateRoomId();
  const hostId = generatePlayerId();
  const sessionToken = generateSessionToken();
  const settings: RoomSettings = {
    ...DEFAULT_ROOM_SETTINGS,
    ...sanitizeSettingsPatch(args.settings),
  };

  const host: Player = {
    id: hostId,
    displayName: cleanName(args.displayName, 'Host'),
    sessionToken,
    socketId: null,
    isHost: true,
    isMaster: settings.moderatorMode === 'ASSISTED',
    isConnected: true,
    isAlive: true,
    roleId: null,
    isProtected: false,
    markedForDeath: false,
    joinedAt: Date.now(),
  };

  const room: GameState = {
    roomId,
    createdAt: Date.now(),
    hostPlayerId: hostId,
    settings,
    phase: 'LOBBY',
    phaseEndsAt: null,
    nightNumber: 0,
    dayNumber: 0,
    players: new Map([[hostId, host]]),
    roleDeck:
      Array.isArray(args.roleDeck) && args.roleDeck.length > 0
        ? sanitizeRoleDeck(args.roleDeck)
        : createDefaultPartyDeck(),
    nightQueue: [],
    currentTurnIndex: 0,
    pendingActions: [],
    pendingInvestigations: new Map(),
    tribunalVotes: new Map(),
    runoffCandidates: null,
    dawnVictims: [],
    dawnSaved: [],
    isPaused: false,
    hapticPulseSeq: 0,
    winningFaction: null,
    winningPlayerIds: [],
    actionLog: [],
    timerToken: null,
  };

  rooms.set(roomId, room);
  sessions.set(sessionToken, { roomId, playerId: hostId });
  return { room, host };
}

/**
 * Adds a player to a room (or rebinds if sessionToken matches).
 *
 * After the deal, newcomers are queued: they get no role, are not alive, and
 * cannot vote or be targeted until the Host starts a rematch.
 */
export function joinRoom(args: {
  roomId: RoomId;
  displayName: unknown;
  sessionToken?: SessionToken;
}): { room: GameState; player: Player } | AckError {
  const room = rooms.get(args.roomId);
  if (!room) return fail('roomNotFound');

  if (args.sessionToken) {
    const existing = [...room.players.values()].find(
      (p) => p.sessionToken === args.sessionToken,
    );
    if (existing) {
      existing.isConnected = true;
      existing.displayName = cleanName(args.displayName, existing.displayName);
      return { room, player: existing };
    }
  }

  const queued = room.phase !== 'LOBBY';
  const playerId = generatePlayerId();
  const sessionToken = generateSessionToken();
  const player: Player = {
    id: playerId,
    displayName: cleanName(args.displayName, 'Giocatore'),
    sessionToken,
    socketId: null,
    isHost: false,
    isMaster: false,
    isConnected: true,
    isAlive: !queued,
    roleId: null,
    isProtected: false,
    markedForDeath: false,
    joinedAt: Date.now(),
    ...(queued ? { isQueued: true } : {}),
  };
  room.players.set(playerId, player);
  sessions.set(sessionToken, { roomId: room.roomId, playerId });
  return { room, player };
}

/** Removes a player and their session (lobby leave / queued leave). */
export function removePlayer(room: GameState, playerId: PlayerId): void {
  const player = room.players.get(playerId);
  if (!player) return;
  sessions.delete(player.sessionToken);
  room.players.delete(playerId);
}

export function lookupSession(
  sessionToken: SessionToken,
): { roomId: RoomId; playerId: PlayerId } | undefined {
  return sessions.get(sessionToken);
}

export function bindSocket(
  roomId: RoomId,
  playerId: PlayerId,
  socketId: string,
): Player | undefined {
  const room = rooms.get(roomId);
  const player = room?.players.get(playerId);
  if (!player) return undefined;
  player.socketId = socketId;
  player.isConnected = true;
  return player;
}

export function markDisconnected(socketId: string): {
  roomId: RoomId;
  playerId: PlayerId;
} | null {
  for (const room of rooms.values()) {
    for (const player of room.players.values()) {
      if (player.socketId === socketId) {
        player.socketId = null;
        player.isConnected = false;
        return { roomId: room.roomId, playerId: player.id };
      }
    }
  }
  return null;
}

/**
 * Deals one card to each non-master player. Refuses decks that would decide
 * the match before it starts (see `planDeal`); over-counted decks are trimmed
 * per team so at least one Ombra is always dealt.
 */
export function dealRoles(room: GameState): { ok: true } | AckError {
  const recipients = [...room.players.values()].filter(
    (p) => !p.isMaster && !p.isQueued,
  );
  const plan = planDeal(room.roleDeck, recipients.length);
  if (!plan.ok) {
    return fail(plan.error, { seats: plan.seats, players: plan.players });
  }
  shuffleInPlace(recipients);
  recipients.forEach((p, i) => {
    p.roleId = plan.cards[i]!;
    p.isAlive = true;
    p.isProtected = false;
    p.markedForDeath = false;
  });
  for (const p of room.players.values()) {
    if (p.isMaster) {
      p.roleId = null;
      p.isAlive = true;
    }
  }
  return { ok: true };
}

function shuffleInPlace<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
}

/**
 * Resets runtime fields for a rematch while keeping roster + settings.
 * Queued players become regular lobby players.
 */
export function resetForRematch(room: GameState): void {
  clearRoomTimer(room.roomId);
  room.phase = 'LOBBY';
  room.phaseEndsAt = null;
  room.nightNumber = 0;
  room.dayNumber = 0;
  room.nightQueue = [];
  room.currentTurnIndex = 0;
  room.pendingActions = [];
  room.pendingInvestigations.clear();
  room.tribunalVotes.clear();
  room.runoffCandidates = null;
  room.dawnVictims = [];
  room.dawnSaved = [];
  room.isPaused = false;
  room.winningFaction = null;
  room.winningPlayerIds = [];
  room.actionLog = [];
  room.timerToken = null;
  for (const p of room.players.values()) {
    p.roleId = null;
    p.isAlive = true;
    p.isProtected = false;
    p.markedForDeath = false;
    delete p.isQueued;
  }
}
