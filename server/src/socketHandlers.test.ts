/**
 * @fileoverview Socket integration tests against a real Socket.io server:
 * malformed payloads on every event must be answered (or ignored) without
 * crashing the process, and the late-join queue works over the wire.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { registerSocketHandlers, type NocturnaServer } from './socketHandlers.js';

const CLIENT_EVENTS = [
  'room:create',
  'room:join',
  'session:rebind',
  'lobby:updateSettings',
  'lobby:updateDeck',
  'lobby:setMaster',
  'lobby:importPreset',
  'game:start',
  'game:beginNight',
  'night:submitAction',
  'master:forceAdvance',
  'master:setPaused',
  'master:cancelAction',
  'master:setPhase',
  'tribunal:vote',
  'game:rematch',
  'room:leave',
] as const;

const MALFORMED: unknown[] = [
  undefined,
  null,
  {},
  [],
  'x',
  42,
  true,
  { roomId: 123, displayName: {}, sessionToken: [] },
  { settings: 'nope', roleDeck: 'nope', preset: 7 },
  { settings: { discussionDurationMs: 'NaN', hapticPolicy: 'TARGETED' } },
  { roleDeck: [null, 1, 'a', { id: '../x' }] },
  { preset: { roles: 'x', settings: null } },
  { preset: { roles: [{}], settings: { assistedTimerMultiplier: -1 } } },
  { turnId: {}, targetPlayerId: 9 },
  { paused: 'yes' },
  { actionId: null },
  { phase: 'ENDED' },
  { targetPlayerId: { $ne: 1 } },
  { playerId: 5 },
];

type AnySocket = Socket;
type Ack = { ok: boolean; error?: string; [k: string]: unknown };

let http: HttpServer;
let ioServer: NocturnaServer;
let url: string;
const sockets: AnySocket[] = [];

async function client(): Promise<AnySocket> {
  const s = connect(url, { transports: ['websocket'], forceNew: true });
  sockets.push(s);
  await new Promise<void>((resolve, reject) => {
    s.once('connect', () => resolve());
    s.once('connect_error', reject);
  });
  return s;
}

function emitAck(s: AnySocket, event: string, payload?: unknown): Promise<Ack> {
  return s.timeout(2_000).emitWithAck(event, payload) as Promise<Ack>;
}

before(async () => {
  http = createServer();
  ioServer = new Server(http) as NocturnaServer;
  registerSocketHandlers(ioServer);
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

after(async () => {
  for (const s of sockets) s.disconnect();
  ioServer.close();
  await new Promise((r) => http.close(r));
});

describe('C1 — malformed socket payloads', () => {
  it('every event answers malformed payloads with ok:false and the server survives', async () => {
    const outsider = await client();
    const host = await client();
    const created = await emitAck(host, 'room:create', { displayName: 'Host' });
    assert.equal(created.ok, true);

    for (const s of [outsider, host]) {
      for (const event of CLIENT_EVENTS) {
        if (event === 'room:leave' || event === 'room:create') continue;
        for (const payload of MALFORMED) {
          const res = await emitAck(s, event, payload);
          assert.equal(typeof res, 'object', `${event} ${JSON.stringify(payload)}`);
          if (res.ok) {
            // Only ack-able no-payload events may succeed, never with junk state.
            assert.ok(
              ['game:rematch', 'lobby:updateSettings', 'lobby:updateDeck', 'lobby:importPreset'].includes(event),
              `${event} accepted ${JSON.stringify(payload)}`,
            );
          } else {
            assert.equal(typeof res.error, 'string');
          }
        }
      }
    }

    // Emits without an ack callback, or with a non-function "ack", are ignored safely.
    for (const event of CLIENT_EVENTS) {
      outsider.emit(event, {});
      outsider.emit(event);
      outsider.emit(event, { roomId: 1 }, 'not-a-function');
    }

    const fresh = await client();
    const again = await emitAck(fresh, 'room:create', { displayName: 'Still alive' });
    assert.equal(again.ok, true);
    assert.match(String(again.roomId), /^\d{6}$/);
  });

  it('room:join with {} no longer throws (original crash repro)', async () => {
    const s = await client();
    const res = await emitAck(s, 'room:join', {});
    assert.deepEqual(res, { ok: false, error: 'invalidPayload' });
  });

  it('malformed lobby edits never persist junk settings', async () => {
    const host = await client();
    const created = await emitAck(host, 'room:create', { displayName: 'H' });
    const states: Array<{ settings: Record<string, unknown> }> = [];
    host.on('sync:state', (v) => states.push(v));
    await emitAck(host, 'lobby:updateSettings', {
      settings: { discussionDurationMs: 'abc', tribunalDurationMs: -1, roomName: 42 },
    });
    await emitAck(host, 'lobby:updateSettings', { settings: { discussionDurationMs: 90_000 } });
    const last = states.at(-1)!;
    assert.equal(last.settings.discussionDurationMs, 90_000);
    assert.equal(last.settings.tribunalDurationMs, 60_000);
    assert.equal(typeof last.settings.roomName, 'string');
    assert.equal(created.ok, true);
  });
});

describe('late join over the wire', () => {
  it('a join after the deal is accepted as queued and cannot vote', async () => {
    const host = await client();
    const created = await emitAck(host, 'room:create', { displayName: 'Host' });
    const roomId = created.roomId as string;
    for (let i = 0; i < 4; i++) {
      const p = await client();
      const res = await emitAck(p, 'room:join', { roomId, displayName: `P${i}` });
      assert.equal(res.ok, true);
      assert.equal(res.queued, false);
    }
    await emitAck(host, 'lobby:updateDeck', {
      roleDeck: [
        { id: 'ombra', name: 'Ombra', faction: 'IMPOSTORS', count: 1, wakeSchedule: { actionType: 'FACTION_VOTE', frequency: 'EVERY_NIGHT', priority: 30, timeMaskingDuration: 20_000 } },
        { id: 'cittadino', name: 'Cittadino', faction: 'VILLAGE', count: 4, wakeSchedule: { actionType: 'NONE', frequency: 'EVERY_NIGHT', priority: 100, timeMaskingDuration: 0 } },
      ],
    });
    assert.deepEqual(await emitAck(host, 'game:start', {}), { ok: true });

    const late = await client();
    let lastView: { you: { isQueued: boolean; roleId: string | null } } | null = null;
    late.on('sync:state', (v) => (lastView = v));
    const joined = await emitAck(late, 'room:join', { roomId, displayName: 'Late' });
    assert.equal(joined.ok, true);
    assert.equal(joined.queued, true);
    const vote = await emitAck(late, 'tribunal:vote', { targetPlayerId: 'ABSTAIN' });
    assert.deepEqual(vote, { ok: false, error: 'queued' });
    const night = await emitAck(late, 'night:submitAction', { turnId: 'x' });
    assert.deepEqual(night, { ok: false, error: 'queued' });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(lastView!.you.isQueued, true);
    assert.equal(lastView!.you.roleId, null);
  });
});
