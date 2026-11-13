import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeMessage } from '../src/shared/messages';

const transport = vi.hoisted(() => ({
  send: vi.fn(async (_tab: number, _message: unknown, _options: { frameId: number }) => {}),
  getURL: vi.fn((path: string) => `chrome-extension://id/${path}`),
}));
vi.mock('../src/shared/browser', () => ({ default: {
  runtime: { getURL: transport.getURL }, tabs: { sendMessage: transport.send },
} }));

let api: typeof import('../src/background/private-chat');
const page = 'chrome-extension://id/chat.html';
const message: RuntimeMessage = { kind: 'chat', entry: { text: 'Room-only text', name: 'Viewer', self: false, ts: 1000 } };

beforeEach(async () => {
  vi.useFakeTimers({ now: 100_000 });
  vi.resetModules();
  transport.send.mockReset().mockResolvedValue(undefined);
  transport.getURL.mockReset().mockImplementation(path => `chrome-extension://id/${path}`);
  api = await import('../src/background/private-chat');
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function register(tab: number, parent: number, frame: number, role: 'chat' | 'captions' = 'chat'): string {
  const token = api.issuePrivateChatToken(tab, parent, role);
  expect(api.registerPrivateChat(tab, frame, page, token)).toBe(role);
  return token;
}

describe('private chat resource and registration boundary', () => {
  it('uses exact protocol, extension host and resource path, including browsers with opaque URL.origin', () => {
    // Node treats these custom schemes as opaque origins. Comparing origin alone
    // would confuse an attacker extension or another scheme with our resource.
    expect(new URL(page).origin).toBe(new URL('moz-extension://attacker/chat.html').origin);
    expect(api.isPrivateChatPage(page)).toBe(true);
    expect(api.isPrivateChatPage(`${page}?view=chat`)).toBe(true);
    for (const url of [undefined, 'not a URL', 'https://id/chat.html', 'moz-extension://id/chat.html',
      'chrome-extension://attacker/chat.html', 'chrome-extension://id/settings.html', `${page}#spoof`]) {
      expect(api.isPrivateChatPage(url)).toBe(false);
    }
    transport.getURL.mockImplementation(path => `moz-extension://firefox-id/${path}`);
    expect(api.isPrivateChatPage('moz-extension://firefox-id/chat.html')).toBe(true);
    expect(api.isPrivateChatPage('moz-extension://other-id/chat.html')).toBe(false);
    expect(api.isPrivateChatPage(page)).toBe(false);
  });

  it('issues independent random 256-bit capability tokens without encoding chat or identity', () => {
    const first = api.issuePrivateChatToken(1, 0, 'chat');
    const second = api.issuePrivateChatToken(1, 0, 'captions');
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(second).toMatch(/^[a-f0-9]{64}$/);
    expect(first).not.toBe(second);
  });

  it('binds registration to its tab, own page and a distinct child frame without consuming on a rejected attempt', () => {
    const token = api.issuePrivateChatToken(1, 4, 'chat');
    expect(api.registerPrivateChat(2, 8, page, token)).toBeNull();
    expect(api.registerPrivateChat(1, 4, page, token)).toBeNull();
    expect(api.registerPrivateChat(1, 8, 'https://video.example/chat.html', token)).toBeNull();
    expect(api.registerPrivateChat(1, 8, 'chrome-extension://attacker/chat.html', token)).toBeNull();
    expect(api.registerPrivateChat(1, 8, page, token)).toBe('chat');
    expect(api.privateChatAuthorized(1, 8, 'get-chat-log')).toBe(true);
    expect(api.privateChatAuthorized(2, 8, 'get-chat-log')).toBe(false);
    expect(api.privateChatAuthorized(1, 4, 'get-chat-log')).toBe(false);
  });

  it('rejects an unauthorized embed, missing token and token replay in a different frame', () => {
    expect(api.registerPrivateChat(1, 7, page, '0'.repeat(64))).toBeNull();
    expect(api.privateChatAuthorized(1, 7, 'get-status')).toBe(false);
    const token = register(1, 0, 9);
    expect(api.registerPrivateChat(1, 10, page, token)).toBeNull();
    expect(api.privateChatAuthorized(1, 10, 'get-status')).toBe(false);
    expect(api.registerPrivateChat(1, 9, page, token)).toBe('chat');
  });

  it('expires unregistered grants after 30 seconds while preserving a registered frame until release', () => {
    const pending = api.issuePrivateChatToken(1, 0, 'chat');
    const active = register(2, 0, 8);
    vi.advanceTimersByTime(30_001);
    expect(api.registerPrivateChat(1, 9, page, pending)).toBeNull();
    expect(api.registerPrivateChat(2, 8, page, active)).toBe('chat');
    expect(api.privateChatAuthorized(2, 8, 'get-chat-log')).toBe(true);
  });

  it('keeps chat authorization narrow and denies chat commands to the caption role', () => {
    register(1, 0, 7, 'chat');
    register(1, 0, 8, 'captions');
    for (const kind of ['get-status', 'get-chat-log', 'send-chat-message']) {
      expect(api.privateChatAuthorized(1, 7, kind)).toBe(true);
      expect(api.privateChatAuthorized(1, 8, kind)).toBe(false);
    }
    for (const kind of ['connect', 'disconnect', 'private-chat-token', 'private-chat-release', 'hud-presenter', 'approve-connection']) {
      expect(api.privateChatAuthorized(1, 7, kind)).toBe(false);
    }
  });
});

describe('grant revocation and capacity', () => {
  it('rejects wrong-parent, child and wrong-tab releases and permits only the issuing parent to revoke', () => {
    const token = register(1, 4, 9);
    api.releasePrivateChat(1, 3, token);
    api.releasePrivateChat(1, 9, token);
    api.releasePrivateChat(2, 4, token);
    expect(api.privateChatAuthorized(1, 9, 'get-status')).toBe(true);
    api.releasePrivateChat(1, 4, token);
    expect(api.privateChatAuthorized(1, 9, 'get-status')).toBe(false);
    expect(api.registerPrivateChat(1, 9, page, token)).toBeNull();
  });

  it('supersedes only the same parent/role, preserving other roles and parents', () => {
    const old = register(1, 0, 5);
    register(1, 0, 6, 'captions');
    register(1, 4, 8, 'chat');
    const replacement = api.issuePrivateChatToken(1, 0, 'chat');
    expect(api.registerPrivateChat(1, 5, page, old)).toBeNull();
    expect(api.privateChatAuthorized(1, 5, 'get-status')).toBe(false);
    expect(api.privateChatAuthorized(1, 8, 'get-status')).toBe(true);
    expect(api.registerPrivateChat(1, 7, page, replacement)).toBe('chat');
    api.sendPrivateChatMessage(1, message);
    expect(transport.send.mock.calls.map(call => call[2].frameId).sort()).toEqual([6, 7, 8]);
  });

  it('caps outstanding grants, reclaims expired pending grants and allows registered cleanup to free capacity', () => {
    for (let tab = 1; tab <= 256; tab++) api.issuePrivateChatToken(tab, 0, 'chat');
    expect(() => api.issuePrivateChatToken(257, 0, 'chat')).toThrow('Private HUD capacity');
    vi.advanceTimersByTime(30_001);
    expect(() => api.issuePrivateChatToken(257, 0, 'chat')).not.toThrow();
    for (let tab = 1; tab <= 255; tab++) register(tab, 0, 7);
    expect(() => api.issuePrivateChatToken(258, 0, 'chat')).toThrow('Private HUD capacity');
    api.forgetPrivateChatTab(1);
    expect(() => api.issuePrivateChatToken(258, 0, 'chat')).not.toThrow();
  });

  it('forgets active and pending capabilities only for the closed tab', () => {
    const active = register(1, 0, 7);
    const pending = api.issuePrivateChatToken(1, 0, 'captions');
    register(2, 0, 7);
    api.forgetPrivateChatTab(1);
    expect(api.registerPrivateChat(1, 7, page, active)).toBeNull();
    expect(api.registerPrivateChat(1, 8, page, pending)).toBeNull();
    expect(api.privateChatAuthorized(1, 7, 'get-status')).toBe(false);
    expect(api.privateChatAuthorized(2, 7, 'get-status')).toBe(true);
  });
});

describe('private frame delivery', () => {
  it('delivers chat/status directly to registered frames in the correct tab, never unregistered embeds or parents', () => {
    register(1, 0, 7, 'chat');
    register(1, 0, 8, 'captions');
    register(2, 0, 9, 'chat');
    api.issuePrivateChatToken(1, 3, 'chat');
    api.sendPrivateChatMessage(1, message);
    expect(transport.send.mock.calls).toEqual([[1, message, { frameId: 7 }], [1, message, { frameId: 8 }]]);
    const status = { kind: 'status', connected: false } as RuntimeMessage;
    transport.send.mockClear();
    api.sendPrivateChatMessage(1, status);
    expect(transport.send.mock.calls).toEqual([[1, status, { frameId: 7 }], [1, status, { frameId: 8 }]]);
    transport.send.mockClear();
    api.sendPrivateChatMessage(1, { kind: 'event', text: 'A public event', ts: 1 });
    api.sendPrivateChatMessage(1, { kind: 'banner', state: 'none', name: '', since: 0 });
    expect(transport.send).not.toHaveBeenCalled();
  });

  it('revokes a failed recipient without revoking its healthy neighbor', async () => {
    register(1, 0, 7);
    register(1, 3, 8);
    transport.send.mockImplementation(async (_tab, _message, options) => { if (options.frameId === 7) throw new Error('frame removed'); });
    api.sendPrivateChatMessage(1, message);
    await Promise.resolve();
    expect(api.privateChatAuthorized(1, 7, 'get-status')).toBe(false);
    expect(api.privateChatAuthorized(1, 8, 'get-status')).toBe(true);
  });

  it('does not revoke a replacement grant when an older frame send rejects late', async () => {
    register(1, 0, 7);
    let reject!: (error: Error) => void;
    transport.send.mockImplementationOnce(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    api.sendPrivateChatMessage(1, message);
    register(1, 0, 8);
    reject(new Error('old frame removed'));
    await Promise.resolve();
    expect(api.privateChatAuthorized(1, 8, 'get-status')).toBe(true);
    transport.send.mockClear();
    api.sendPrivateChatMessage(1, message);
    expect(transport.send.mock.calls).toEqual([[1, message, { frameId: 8 }]]);
  });
});
