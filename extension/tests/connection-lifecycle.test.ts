import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession } from '../src/background/state';
import { connect, disconnect, reconnectTick } from '../src/background/connection';
import { loadSettings } from '../src/shared/settings';

vi.mock('../src/shared/settings', () => ({
  loadSettings: vi.fn(),
  ensureDeviceName: vi.fn(async () => 'Device'),
}));
const settings = {
  trustedRelayUrls: ['wss://tab.example'],
  serverUrl: 'wss://global.example', room: '', deviceName: 'Device', autoConnect: true,
  overlayEnabled: true, driftThreshold: 2, language: 'en' as const,
};
class Socket {
  static created: Socket[] = [];
  sent: string[] = [];
  private listeners = new Map<string, Array<(event: { data?: string }) => void>>();
  constructor(readonly url: string) { Socket.created.push(this); }
  addEventListener(type: string, listener: (event: { data?: string }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, data?: string, close?: { code: number; reason: string }) {
    for (const listener of this.listeners.get(type) ?? []) listener({ data, ...close });
  }
  close() { this.emit('close'); }
  send(raw: string) { this.sent.push(raw); }
}
function acceptLegacyRoom(socket: Socket): void {
  socket.emit('message', JSON.stringify({ type: 'ROSTER', self: 1, peers: [
    { id: 1, name: 'Device', isHost: true, hasControl: false, detached: false },
  ] }));
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  Socket.created = [];
  vi.mocked(loadSettings).mockResolvedValue(settings);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('connection lifecycle', () => {
  it('rejects invalid room and relay URLs before constructing a socket', async () => {
    const s = createSession(1);
    expect((await connect(s, 'x'.repeat(21))).error).toBe('ROOM_INVALID');
    expect((await connect(s, 'ABCDE', 'https://relay.example')).error).toBe('SERVER_INVALID');
    expect((await connect(s, 'ABCDE', 'wss://relay.example/#fragment')).error).toBe('SERVER_INVALID');
    expect(Socket.created).toHaveLength(0);
    expect(s.connectionState).toBe('error');
  });
  it('requires relay approval and encrypts all non-loopback connections', async () => {
    const s = createSession(1);
    expect((await connect(s, 'ABCDE', 'wss://unknown.example')).error).toBe('RELAY_NOT_APPROVED');
    expect((await connect(s, 'ABCDE', 'ws://global.example')).error).toBe('SERVER_INVALID');
    expect(Socket.created).toHaveLength(0);
    vi.mocked(loadSettings).mockResolvedValueOnce({ ...settings, serverUrl: 'ws://localhost:8787' });
    expect(await connect(s, 'ABCDE', 'ws://localhost:8787')).toEqual({ ok: true });
    expect(Socket.created[0].url).toBe('ws://localhost:8787/room/ABCDE');
    disconnect(s);
  });
  it('anchors the approved page origin from explicit connect metadata with secrets stripped', async () => {
    const s = createSession(1);
    await connect(s, 'ABCDE', undefined, 'https://video.example/watch?v=1&token=secret#syncwatch=ABCDE');
    expect(s.approvedOrigin).toBe('https://video.example');
    expect(s.pageUrl).toBe('https://video.example/watch?v=1');
    expect(s.navSuspended).toBe(false);
    await connect(s, 'ABCDE'); // reconnection cannot replace the approved origin
    expect(s.approvedOrigin).toBe('https://video.example');
    disconnect(s);
  });
  it('publishes connecting/connected and sends the selected room on open', async () => {
    const s = createSession(1);
    expect(await connect(s, '  ABCDE  ')).toEqual({ ok: true });
    expect(s.connectionState).toBe('connecting');
    expect(s.connected).toBe(false);
    const ws = Socket.created[0];
    expect(ws.url).toBe('wss://global.example/room/ABCDE');
    ws.emit('open');
    expect(s.connectionState).toBe('connecting');
    await vi.advanceTimersByTimeAsync(750);
    expect(s.connected).toBe(false);
    acceptLegacyRoom(ws);
    expect(s.connectionState).toBe('connected');
    expect(JSON.parse(ws.sent[0])).toEqual({ type: 'JOIN', room: 'ABCDE', name: 'Device', version: 2 });
    disconnect(s);
    expect(s.connectionState).toBe('disconnected');
    expect(s.reconnectTimer).toBeNull();
  });
  it('cancels a pending async connect when the user disconnects', async () => {
    let resolve!: (value: typeof settings) => void;
    vi.mocked(loadSettings).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    const s = createSession(1);
    const pending = connect(s, 'ABCDE');
    disconnect(s);
    resolve(settings);
    expect(await pending).toEqual({ ok: false, error: 'CONNECT_CANCELLED' });
    expect(Socket.created).toHaveLength(0);
  });
  it('ignores stale close events and preserves the per-tab relay on reconnect', async () => {
    const s = createSession(1);
    await connect(s, 'ABCDE', 'wss://tab.example');
    const old = Socket.created[0];
    old.emit('open');
    await connect(s, 'FGHJK');
    const current = Socket.created[1];
    current.emit('open');
    acceptLegacyRoom(current);
    old.emit('close');
    expect(s.connected).toBe(true);
    expect(current.url).toBe('wss://tab.example/room/FGHJK');
    current.emit('close');
    expect(s.connectionState).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(2000);
    expect(Socket.created[2].url).toBe('wss://tab.example/room/FGHJK');
    disconnect(s);
  });
  it('keeps a full room in a stable error until the user deliberately retries', async () => {
    const s = createSession(1);
    await connect(s, 'ABCDE');
    Socket.created[0].emit('open');
    Socket.created[0].emit('close', undefined, { code: 1013, reason: 'room full' });
    expect(s.connectionState).toBe('error');
    expect(s.error).toBe('ROOM_FULL');
    expect(s.connected).toBe(false);
    expect(s.intentionalClose).toBe(true);
    expect(s.reconnectTimer).toBeNull();
    await vi.advanceTimersByTimeAsync(120000);
    reconnectTick(s);
    expect(Socket.created).toHaveLength(1);
    expect(s.error).toBe('ROOM_FULL');
    await connect(s, 'ABCDE');
    expect(Socket.created).toHaveLength(2);
    expect(s.intentionalClose).toBe(false);
    expect(s.error).toBeUndefined();
    expect(s.connectionState).toBe('connecting');
    Socket.created[1].emit('open');
    acceptLegacyRoom(Socket.created[1]);
    expect(s.connected).toBe(true);
    disconnect(s);
  });
  it('times out a socket that never opens and schedules reconnection', async () => {
    const s = createSession(1);
    await connect(s, 'ABCDE');
    await vi.advanceTimersByTimeAsync(12000);
    expect(s.connected).toBe(false);
    expect(s.connectionState).toBe('reconnecting');
    expect(s.reconnectTimer).not.toBeNull();
    disconnect(s);
  });
});
