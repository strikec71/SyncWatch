import { afterEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  message: undefined as unknown as (msg: unknown, sender: unknown, respond: (response: unknown) => void) => void,
  removed: undefined as unknown as (tabId: number) => void,
  send: vi.fn(async () => {}),
}));
vi.mock('../src/shared/browser', () => ({ default: {
  runtime: {
    id: 'own-id', getURL: (path: string) => 'chrome-extension://own-id/' + path,
    onMessage: { addListener: (listener: typeof bridge.message) => { bridge.message = listener; } },
    onInstalled: { addListener() {} }, onStartup: { addListener() {} },
  },
  tabs: { sendMessage: bridge.send, onUpdated: { addListener() {} }, onRemoved: { addListener: (listener: typeof bridge.removed) => { bridge.removed = listener; } } },
  alarms: { clear: async () => true, onAlarm: { addListener() {} } },
  action: { onClicked: { addListener() {} }, setBadgeText: async () => {}, setTitle: async () => {} },
  storage: { onChanged: { addListener() {} } },
} }));
vi.mock('../src/shared/settings', () => ({
  loadSettings: async () => ({ overlayEnabled: true, language: 'en' }),
  saveSettings: async () => ({}), migrateSettings: async () => {},
}));
import '../src/background/index';
import { getSession, forgetSession } from '../src/background/state';

function send(msg: unknown, tabId = 901, frameId = 0) {
  let response: unknown;
  bridge.message(msg, { tab: { id: tabId }, frameId }, (value) => { response = value; });
  return response;
}
afterEach(() => { bridge.removed(901); bridge.removed(902); bridge.send.mockClear(); forgetSession(901); forgetSession(902); });

describe('runtime sender and shape security', () => {
  it('rejects a different extension id before touching session state', () => {
    const s = getSession(901);
    s.connected = true;
    bridge.message({ kind: 'disconnect' }, { id: 'another-extension', tab: { id: 901 }, frameId: 0 }, () => {});
    expect(s.connected).toBe(true);
  });
  it('rejects malformed runtime flags instead of treating strings as booleans', () => {
    const s = getSession(901);
    expect(send({ kind: 'set-mode', detached: 'false' })).toEqual({ ok: false, error: 'INVALID_MESSAGE' });
    expect(s.detached).toBe(false);
  });
  it('rejects relay approval from content pages even when its sender id belongs to this extension', () => {
    let result: unknown;
    bridge.message({ kind: 'approve-connection', tabId: 901, room: 'ABCDE', serverUrl: 'wss://relay.example' },
      { id: 'own-id', url: 'https://video.example/watch', tab: { id: 901 }, frameId: 0 }, response => { result = response; });
    expect(result).toEqual({ ok: false, error: 'UNAUTHORIZED' });
  });
});

describe('fullscreen chat shortcut bridge', () => {
  it('seeds late frames only while the tab is connected and its HUD enabled chat', () => {
    expect(send({ kind: 'query-chat-availability' }, 901, 3)).toEqual({ enabled: false });
    send({ kind: 'hud-fullscreen', fullscreen: true });
    expect(send({ kind: 'query-chat-availability' }, 901, 3)).toEqual({ enabled: false });
    const s = getSession(901);
    s.connected = true;
    send({ kind: 'hud-fullscreen', fullscreen: true });
    expect(send({ kind: 'query-chat-availability' }, 901, 3)).toEqual({ enabled: true });
    s.connected = false;
    expect(send({ kind: 'query-chat-availability' }, 901, 3)).toEqual({ enabled: false });
  });
  it('forwards child Enter only to the eligible tab and rejects child eligibility updates', () => {
    getSession(901).connected = true;
    send({ kind: 'hud-fullscreen', fullscreen: true });
    send({ kind: 'hud-fullscreen', fullscreen: false }, 901, 3);
    expect(send({ kind: 'query-chat-availability' }, 901, 3)).toEqual({ enabled: true });
    bridge.send.mockClear();
    send({ kind: 'chat-input-request' }, 901, 3);
    expect(bridge.send).toHaveBeenCalledWith(901, { kind: 'chat-input-request' }, { frameId: 0 });
    bridge.send.mockClear();
    send({ kind: 'chat-input-request' }, 902, 3);
    getSession(901).connected = false;
    send({ kind: 'chat-input-request' }, 901, 3);
    expect(bridge.send).not.toHaveBeenCalled();
  });
  it('lets only the selected presenter control shortcuts and directs Enter to its frame', () => {
    getSession(901).connected = true;
    send({ kind: 'hud-presenter', active: true }, 901, 7);
    send({ kind: 'hud-fullscreen', fullscreen: true }, 901, 7);
    send({ kind: 'hud-fullscreen', fullscreen: false }, 901, 0);
    send({ kind: 'hud-fullscreen', fullscreen: false }, 901, 3);
    expect(send({ kind: 'query-chat-availability' }, 901, 3)).toEqual({ enabled: true });
    bridge.send.mockClear();
    send({ kind: 'chat-input-request' }, 901, 3);
    expect(bridge.send.mock.calls).toEqual([[901, { kind: 'chat-input-request' }, { frameId: 7 }]]);
    send({ kind: 'hud-presenter', active: false }, 901, 3);
    expect(send({ kind: 'query-chat-availability' }, 901, 3)).toEqual({ enabled: true });
    send({ kind: 'hud-presenter', active: false }, 901, 7);
    expect(send({ kind: 'query-chat-availability' }, 901, 3)).toEqual({ enabled: false });
    expect(bridge.send).toHaveBeenCalledWith(901, { kind: 'hud-presenter', active: false }, { frameId: 0 });
    expect(bridge.send).toHaveBeenCalledWith(901, expect.objectContaining({ kind: 'status' }), { frameId: 0 });
  });
  it('clears eligibility on disconnect and tab removal even if the tab id is reused', () => {
    getSession(901).connected = true;
    send({ kind: 'hud-fullscreen', fullscreen: true });
    send({ kind: 'disconnect' });
    getSession(901).connected = true;
    expect(send({ kind: 'query-chat-availability' })).toEqual({ enabled: false });
    send({ kind: 'hud-fullscreen', fullscreen: true });
    bridge.removed(901);
    getSession(901).connected = true;
    expect(send({ kind: 'query-chat-availability' })).toEqual({ enabled: false });
  });
});

describe('page policy for frame video availability', () => {
  const report = (url: string, present = true) => bridge.message(
    {kind:'video-presence',present}, {tab:{id:901,url},frameId:3}, () => {},
  );
  const query = (url: string) => {
    let result: unknown;
    bridge.message({kind:'query-video'},{tab:{id:901,url},frameId:0}, value => {result=value;});
    return result;
  };
  it.each(['https://www.google.com/search?q=film','https://www.youtube.com/'])('rejects a child-frame preview on %s', url => {
    report(url);
    expect(query(url)).toEqual({available:false});
  });
  it('accepts an embedded player on a watch page', () => {
    report('https://video.example/watch');
    expect(query('https://video.example/watch')).toEqual({available:true});
  });
  it('does not reuse a previous watch page availability on the YouTube homepage', () => {
    report('https://www.youtube.com/watch?v=abc');
    expect(query('https://www.youtube.com/watch?v=abc')).toEqual({available:true});
    expect(query('https://www.youtube.com/')).toEqual({available:false});
  });
});
