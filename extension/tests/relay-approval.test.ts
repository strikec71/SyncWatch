import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  listener: undefined as unknown as (raw: unknown, sender: unknown, response: (value: unknown) => void) => unknown,
  created: vi.fn(async (_options: { url: string }) => ({ id: 99 })),
  saved: vi.fn(async (_patch: Record<string, unknown>) => ({})),
  settings: { serverUrl: 'wss://old.example', trustedRelayUrls: ['wss://old.example'], room: '', deviceName: 'Device', language: 'en', overlayEnabled: true, autoConnect: true, driftThreshold: 2 },
}));
vi.mock('../src/shared/browser', () => ({ default: {
  runtime: {
    id: 'own-id', getURL: (path: string) => 'chrome-extension://own-id/' + path,
    onMessage: { addListener: (listener: typeof harness.listener) => { harness.listener = listener; } },
    onInstalled: { addListener() {} }, onStartup: { addListener() {} },
  },
  tabs: {
    create: harness.created,
    get: async (id: number) => ({ id, url: 'https://video.example/watch?v=1&token=secret' }),
    sendMessage: async () => {}, onRemoved: { addListener() {} },
  },
  alarms: { create() {}, clear: async () => true, onAlarm: { addListener() {} } },
  action: { onClicked: { addListener() {} }, setBadgeText: async () => {}, setTitle: async () => {} },
  storage: { onChanged: { addListener() {} } },
} }));
vi.mock('../src/shared/settings', () => ({
  loadSettings: async () => harness.settings,
  saveSettings: async (patch: Record<string, unknown>) => { await harness.saved(patch); Object.assign(harness.settings, patch); return harness.settings; },
  ensureDeviceName: async () => 'Device', migrateSettings: async () => {},
}));
import '../src/background/index';
import { forgetSession, peekSession } from '../src/background/state';
import { disconnect } from '../src/background/connection';

class Socket {
  static urls: string[] = [];
  constructor(url: string) { Socket.urls.push(url); }
  addEventListener() {}
  close() {}
}
function request(raw: unknown, url = 'https://video.example/watch', tabId = 42) {
  return new Promise<unknown>(resolve => {
    harness.listener(raw, { id: 'own-id', url, frameId: 0, tab: { id: tabId, url: 'https://video.example/watch?v=1' } }, resolve);
  });
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  Socket.urls = [];
  Object.assign(harness.settings, { serverUrl: 'wss://old.example', trustedRelayUrls: ['wss://old.example'] });
  harness.created.mockClear(); harness.saved.mockClear();
});
afterEach(() => {
  const s = peekSession(42); if (s) disconnect(s); forgetSession(42);
  vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals();
});

describe('extension-owned relay approval boundary', () => {
  it('opens an extension settings page without approving or connecting the invitation relay', async () => {
    expect(await request({ kind: 'open-settings', room: 'ABCDE', serverUrl: 'wss://new.example/' })).toEqual({ ok: true });
    const url = new URL(harness.created.mock.calls[0][0].url);
    expect(url.protocol + '//' + url.host + url.pathname).toBe('chrome-extension://own-id/settings.html');
    const fragment = new URLSearchParams(url.hash.slice(1));
    expect(fragment.get('tab')).toBe('42');
    expect(fragment.get('room')).toBe('ABCDE');
    expect(fragment.get('relay')).toBe('wss://new.example');
    expect(harness.saved).not.toHaveBeenCalled();
    expect(Socket.urls).toEqual([]);
  });
  it('rejects direct content-script requests to connect to an unapproved relay', async () => {
    expect(await request({ kind: 'connect', room: 'ABCDE', serverUrl: 'wss://new.example' })).toEqual({ ok: false, error: 'RELAY_NOT_APPROVED' });
    expect(harness.saved).not.toHaveBeenCalled();
    expect(Socket.urls).toEqual([]);
  });
  it('rejects approval from ordinary web and other extension resources', async () => {
    for (const url of ['https://video.example/watch', 'chrome-extension://own-id/chat.html', 'chrome-extension://own-id/settings.html?fake=1']) {
      expect(await request({ kind: 'approve-connection', tabId: 42, room: 'ABCDE', serverUrl: 'wss://new.example' }, url)).toEqual({ ok: false, error: 'UNAUTHORIZED' });
    }
    expect(harness.saved).not.toHaveBeenCalled();
    expect(Socket.urls).toEqual([]);
  });
  it('approves only after a private settings-page request and anchors the actual target tab origin', async () => {
    expect(await request({ kind: 'approve-connection', tabId: 42, room: 'ABCDE', serverUrl: 'wss://New.Example/' }, 'chrome-extension://own-id/settings.html#tab=42', 99)).toEqual({ ok: true });
    expect(harness.saved).toHaveBeenCalledWith({ serverUrl: 'wss://new.example', room: 'ABCDE', trustedRelayUrls: ['wss://old.example', 'wss://new.example'] });
    expect(Socket.urls).toEqual(['wss://new.example/room/ABCDE']);
    expect(peekSession(42)).toMatchObject({ approvedOrigin: 'https://video.example', pageUrl: 'https://video.example/watch?v=1', navSuspended: false });
    expect(peekSession(99)).toBeUndefined();
  });
});
