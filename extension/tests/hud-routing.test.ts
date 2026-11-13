import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BannerMsg, RuntimeMessage } from '../src/shared/messages';

const transport = vi.hoisted(() => ({ send: vi.fn(async (_tab: number, _msg: unknown, _options: { frameId: number }) => {}) }));
vi.mock('../src/shared/browser', () => ({ default: { tabs: { sendMessage: transport.send } } }));
import { forgetHudTab, hudPresenterFrame, sendHudMessage, sendToHudPresenter, setHudPresenter } from '../src/background/hud-routing';

afterEach(() => { forgetHudTab(71); forgetHudTab(72); transport.send.mockReset(); });
const banner: BannerMsg = { kind: 'banner', state: 'peer-paused', since: 0, name: 'Viewer' };

describe('fullscreen HUD routing', () => {
  it('defaults to frame 0 without broadcasting UI into unrelated video frames', () => {
    sendHudMessage(71, banner);
    expect(transport.send.mock.calls).toEqual([[71, banner, { frameId: 0 }]]);
  });
  it('mirrors UI to the retained top HUD and the selected child, within the same tab', () => {
    setHudPresenter(71, 4, true);
    expect(transport.send).toHaveBeenCalledWith(71, { kind: 'hud-presenter', active: true }, { frameId: 0 });
    transport.send.mockClear();
    const messages: RuntimeMessage[] = [
      banner,
      { kind: 'event', text: 'Connected', ts: 1 },
      { kind: 'chat', entry: { text: 'hello', name: 'A', ts: 1, self: false } },
      { kind: 'control-request', from: 2, name: 'A' },
    ];
    for (const msg of messages) {
      sendHudMessage(71, msg);
      expect(transport.send).toHaveBeenCalledWith(71, msg, { frameId: 0 });
      expect(transport.send).toHaveBeenCalledWith(71, msg, { frameId: 4 });
    }
    transport.send.mockClear();
    sendHudMessage(72, banner);
    expect(transport.send.mock.calls).toEqual([[72, banner, { frameId: 0 }]]);
  });
  it('routes focus requests only to the current presenter and ignores stale releases', () => {
    expect(setHudPresenter(71, 0, true)).toBe(false);
    setHudPresenter(71, 4, true);
    setHudPresenter(71, 7, true);
    expect(setHudPresenter(71, 4, false)).toBe(false);
    expect(hudPresenterFrame(71)).toBe(7);
    transport.send.mockClear();
    sendToHudPresenter(71, { kind: 'chat-input-request' });
    expect(transport.send.mock.calls).toEqual([[71, { kind: 'chat-input-request' }, { frameId: 7 }]]);
    expect(setHudPresenter(71, 7, false)).toBe(true);
    expect(hudPresenterFrame(71)).toBe(0);
    expect(transport.send).toHaveBeenCalledWith(71, { kind: 'hud-presenter', active: false }, { frameId: 0 });
  });
  it('replays an existing pause banner to a newly presenting child', () => {
    sendHudMessage(71, banner);
    transport.send.mockClear();
    setHudPresenter(71, 4, true);
    expect(transport.send).toHaveBeenCalledWith(71, banner, { frameId: 4 });
  });
  it('restores the top HUD if its child was removed before the next push', async () => {
    setHudPresenter(71, 4, true);
    transport.send.mockImplementation(async (_tab, _msg, options) => {
      if (options.frameId === 4) throw new Error('frame removed');
    });
    sendHudMessage(71, banner);
    await Promise.resolve();
    await Promise.resolve();
    expect(hudPresenterFrame(71)).toBe(0);
    expect(transport.send).toHaveBeenCalledWith(71, { kind: 'hud-presenter', active: false }, { frameId: 0 });
  });
  it('forgets both presenter and banner when a tab is closed', () => {
    sendHudMessage(71, banner);
    setHudPresenter(71, 4, true);
    forgetHudTab(71);
    transport.send.mockClear();
    setHudPresenter(71, 9, true);
    expect(transport.send.mock.calls).toEqual([[71, { kind: 'hud-presenter', active: true }, { frameId: 0 }]]);
  });
});
