import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Room } from '../src/room';
import worker, { type Env } from '../src/index';
import { electHost, shapeRoster, decide, type PeerState } from '../src/roomLogic';
import {
  createMessageBudget, takeMessageToken, oversizedText, MESSAGE_BURST, MAX_WIRE_BYTES,
  JOIN_DEADLINE_MS, REAP_INTERVAL_MS, STALE_PEER_MS, TRUSTED_ROOM_HEADER,
} from '../src/security';

class Socket {
  sent: Array<Record<string, any>> = [];
  closed: Array<{ code: number; reason: string }> = [];
  accepted = false;
  private listeners = new Map<string, Array<(event: { data?: unknown }) => void>>();
  accept() { this.accepted = true; }
  close(code: number, reason: string) {
    this.closed.push({ code, reason });
    for (const listener of this.listeners.get('close') ?? []) listener({});
  }
  send(raw: string) {
    if (this.closed.length) throw new Error('closed');
    this.sent.push(JSON.parse(raw));
  }
  addEventListener(type: string, listener: (event: { data?: unknown }) => void) {
    this.listeners.set(type, [...this.listeners.get(type) ?? [], listener]);
  }
  raw(data: unknown) { for (const listener of this.listeners.get('message') ?? []) listener({ data }); }
  receive(message: unknown) { this.raw(JSON.stringify(message)); }
}

function harness() {
  const storage = { setAlarm: vi.fn(async (_when: number) => {}) };
  const room = new Room({ storage } as unknown as DurableObjectState, {});
  const accept = (socket: Socket, code = 'ABCDE') => {
    (room as unknown as { accept(socket: Socket, code: string): void }).accept(socket, code);
  };
  const socket = (joined = true) => {
    const value = new Socket();
    accept(value);
    if (joined) value.receive({ type: 'JOIN', room: 'ABCDE', name: 'Viewer' });
    return value;
  };
  return { room, storage, accept, socket };
}

beforeEach(() => vi.useFakeTimers({ now: 100_000 }));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('constant-space message budget', () => {
  it('shares a bounded burst, refills gradually and does not grant tokens on clock rollback', () => {
    const budget = createMessageBudget(1000);
    for (let i = 0; i < MESSAGE_BURST; i++) expect(takeMessageToken(budget, 1000)).toBe(true);
    expect(takeMessageToken(budget, 1000)).toBe(false);
    expect(takeMessageToken(budget, 999)).toBe(false);
    expect(takeMessageToken(budget, 1099)).toBe(false);
    expect(takeMessageToken(budget, 1100)).toBe(true);
    expect(takeMessageToken(budget, 1100)).toBe(false);
    expect(takeMessageToken(budget, 1_000_000)).toBe(true);
    expect(budget.tokens).toBe(MESSAGE_BURST - 1);
  });
  it('counts UTF-8 bytes rather than allowing multibyte payloads through a character cap', () => {
    expect(oversizedText('a'.repeat(MAX_WIRE_BYTES))).toBe(false);
    expect(oversizedText('a'.repeat(MAX_WIRE_BYTES + 1))).toBe(true);
    expect(oversizedText('💥'.repeat(5000))).toBe(true);
  });
});

describe('WebSocket admission and frame enforcement', () => {
  it('never elects, serializes or sends room traffic to an unjoined transport', () => {
    const { socket } = harness();
    const pending = socket(false);
    const joined = socket();
    expect(joined.sent.at(-1)).toMatchObject({ type: 'ROSTER', self: 2, peers: [{ id: 2, isHost: true }] });
    joined.receive({ type: 'CHAT', text: 'private room traffic', ts: 1 });
    joined.receive({ type: 'STATE', action: 'pause', currentTime: 5, paused: true, ts: 1, to: 1 });
    expect(pending.sent).toEqual([]);
  });
  it('applies the same unjoined gate to pure election, roster and relay decisions', () => {
    const pending: PeerState = { connId: 1, name: '', isHost: false, hasControl: false, detached: false, joined: false };
    expect(electHost([pending])).toBeNull();
    expect(shapeRoster([pending], 1).peers).toEqual([]);
    expect(decide({ type: 'PING', ts: 1 }, pending, 1)).toEqual({ kind: 'drop' });
  });
  it.each([
    { type: 'PING', ts: 1 }, { type: 'MODE', detached: false },
    { type: 'STATE', action: 'pause', currentTime: 1, paused: true, ts: 1 },
  ])('requires JOIN before any other frame: %j', message => {
    const pending = harness().socket(false);
    pending.receive(message);
    expect(pending.closed).toEqual([{ code: 1008, reason: 'join required' }]);
  });
  it('binds JOIN to its trusted route and forbids repeat JOIN/reset attempts', () => {
    const { socket } = harness();
    const mismatched = socket(false);
    mismatched.receive({ type: 'JOIN', room: 'OTHER', name: 'Intruder' });
    expect(mismatched.closed).toEqual([{ code: 1008, reason: 'room mismatch' }]);
    const joined = socket();
    joined.receive({ type: 'JOIN', room: 'ABCDE', name: 'Rename' });
    expect(joined.closed).toEqual([{ code: 1008, reason: 'already joined' }]);
  });
  it.each([
    { type: 'ROSTER', self: 1, peers: [] }, { type: 'SNAPSHOT_REQ', target: 1 },
    { type: 'STATE', action: 'rate', currentTime: 0, paused: true, ts: 1, rate: 17 },
    { type: 'STATE', action: 'seek', currentTime: -1, paused: true, ts: 1 },
    { type: 'CHAT', text: 'date overflow', ts: 8_640_000_000_000_001 },
  ])('closes invalid or server-only client payloads: %j', message => {
    const socket = harness().socket();
    socket.receive(message);
    expect(socket.closed).toEqual([{ code: 1008, reason: 'invalid message' }]);
  });
  it.each([['binary', new ArrayBuffer(4), 1003], ['invalid JSON', '{broken', 1008],
    ['oversized ASCII', 'x'.repeat(MAX_WIRE_BYTES + 1), 1009],
    ['oversized UTF-8', '💥'.repeat(5000), 1009]] as const)('closes %s frames before dispatch', (_name, raw, code) => {
    const socket = harness().socket();
    socket.raw(raw);
    expect(socket.closed[0].code).toBe(code);
  });
  it('charges one bucket across PING/MODE/STATE and isolates another participant', () => {
    const { socket } = harness();
    const sender = socket(), peer = socket();
    for (let i = 0; i < 20; i++) sender.receive({ type: 'PING', ts: 1 });
    for (let i = 0; i < MESSAGE_BURST - 21; i++) sender.receive({ type: 'MODE', detached: false });
    expect(sender.closed).toEqual([]);
    sender.receive({ type: 'STATE', action: 'pause', currentTime: 0, paused: true, ts: 1 });
    expect(sender.closed).toEqual([{ code: 1008, reason: 'message rate exceeded' }]);
    peer.receive({ type: 'PING', ts: 1 });
    expect(peer.closed).toEqual([]);
    expect(peer.sent.at(-1)).toMatchObject({ type: 'PING' });
  });
  it('preserves the supported playback rate boundary values', () => {
    const socket = harness().socket();
    for (const rate of [1 / 16, 16]) socket.receive({ type: 'STATE', action: 'rate', currentTime: 0, paused: true, ts: 1, rate });
    expect(socket.closed).toEqual([]);
  });
});

describe('deadline, capacity and idle reaping', () => {
  it('expires silent unjoined sockets on an alarm without incoming messages, then stops scheduling', async () => {
    const { room, storage, socket } = harness();
    const pending = socket(false);
    await room.alarm();
    expect(storage.setAlarm).toHaveBeenLastCalledWith(Date.now() + JOIN_DEADLINE_MS);
    vi.setSystemTime(Date.now() + JOIN_DEADLINE_MS);
    await room.alarm();
    expect(pending.closed[0].code).toBe(1001);
    expect(storage.setAlarm).toHaveBeenCalledOnce();
  });
  it('does not let a late JOIN evade its deadline even before an alarm runs', () => {
    const { socket } = harness();
    const pending = socket(false);
    vi.setSystemTime(Date.now() + JOIN_DEADLINE_MS);
    pending.receive({ type: 'JOIN', room: 'ABCDE', name: 'Late' });
    expect(pending.closed).toEqual([{ code: 1008, reason: 'join timeout' }]);
  });
  it('reaps silent joined peers periodically and bounds alarm scheduling', async () => {
    const { room, storage, socket } = harness();
    const joined = socket();
    await room.alarm();
    expect(storage.setAlarm).toHaveBeenLastCalledWith(Date.now() + REAP_INTERVAL_MS);
    vi.setSystemTime(Date.now() + STALE_PEER_MS);
    await room.alarm();
    expect(joined.closed[0]).toEqual({ code: 1001, reason: 'stale' });
    expect(storage.setAlarm).toHaveBeenCalledTimes(2);
  });
  it('reaps expired capacity before deciding whether a new connection fits', () => {
    const { socket } = harness();
    const old = Array.from({ length: 10 }, () => socket(false));
    const full = socket(false);
    expect(full.closed[0].code).toBe(1013);
    vi.setSystemTime(Date.now() + JOIN_DEADLINE_MS);
    const fresh = socket();
    expect(old.every(value => value.closed.length === 1)).toBe(true);
    expect(fresh.closed).toEqual([]);
    expect(fresh.sent.at(-1)).toMatchObject({ type: 'ROSTER', peers: [{ isHost: true }] });
  });
  it('requires a trusted Worker route header and alarm storage at the public entry point', async () => {
    const request = (headers: HeadersInit) => new Request('https://relay.example/room/ABCDE', { headers });
    const { room } = harness();
    expect((await room.fetch(request({ upgrade: 'websocket' }))).status).toBe(403);
    const unsupported = new Room({} as DurableObjectState, {});
    expect((await unsupported.fetch(request({ upgrade: 'websocket', [TRUSTED_ROOM_HEADER]: 'ABCDE' }))).status).toBe(503);
  });
  it('schedules the first JOIN deadline before returning an accepted upgrade', async () => {
    const { room, storage } = harness();
    const pairs: Socket[][] = [];
    vi.stubGlobal('WebSocketPair', class {
      0 = new Socket();
      1 = new Socket();
      constructor() { pairs.push([this[0], this[1]]); }
    });
    const NativeResponse = Response;
    vi.stubGlobal('Response', function(body: BodyInit | null, init: ResponseInit & { webSocket?: unknown }) {
      return init?.status === 101 ? { status: 101, webSocket: init.webSocket } : new NativeResponse(body, init);
    });
    const response = await room.fetch(new Request('https://relay.example/room/ABCDE', { headers: { upgrade: 'WebSocket', [TRUSTED_ROOM_HEADER]: 'ABCDE' } }));
    expect(response.status).toBe(101);
    expect(storage.setAlarm).toHaveBeenCalledExactlyOnceWith(Date.now() + JOIN_DEADLINE_MS);
    pairs[0][1].receive({ type: 'JOIN', room: 'OTHER', name: 'Mismatch' });
    expect(pairs[0][1].closed[0]).toEqual({ code: 1008, reason: 'room mismatch' });
  });
  it('fails closed when initial alarm scheduling fails, releasing its accepted transport', async () => {
    const { room, storage } = harness();
    const server = new Socket();
    storage.setAlarm.mockRejectedValueOnce(new Error('storage unavailable'));
    vi.stubGlobal('WebSocketPair', class { 0 = new Socket(); 1 = server; });
    const response = await room.fetch(new Request('https://relay.example/room/ABCDE', { headers: { upgrade: 'websocket', [TRUSTED_ROOM_HEADER]: 'ABCDE' } }));
    expect(response.status).toBe(503);
    expect(server.closed).toEqual([{ code: 1011, reason: 'room unavailable' }]);
  });
});

describe('HTTP boundary and executable-content policy', () => {
  it.each(['chrome-extension://example', 'moz-extension://example'])('overwrites spoofed route metadata without blocking extension origin %s', async origin => {
    const fetch = vi.fn(async () => new Response('forwarded'));
    const env = { ROOM: { idFromName: vi.fn(name => name), get: () => ({ fetch }) } } as unknown as Env;
    await worker.fetch(new Request('https://relay.example/room/ABCDE', { headers: { [TRUSTED_ROOM_HEADER]: 'OTHER', origin } }), env);
    const forwarded = fetch.mock.calls[0][0] as unknown as Request;
    expect(forwarded.headers.get(TRUSTED_ROOM_HEADER)).toBe('ABCDE');
    expect(forwarded.headers.get('origin')).toBe(origin);
  });
  it.each(['/join', '/r/ABCDE', '/privacy'])('hash-authorizes only the shipped scripts/styles and suppresses referrers/framing: %s', async path => {
    const response = await worker.fetch(new Request('https://relay.example' + path), {} as Env);
    const html = await response.text();
    const policy = response.headers.get('content-security-policy')!;
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("base-uri 'none'");
    expect(policy).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
    for (const match of html.matchAll(/<(?:script|style)>([\s\S]*?)<\/(?:script|style)>/g)) {
      expect(policy).toContain(`'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`);
    }
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
