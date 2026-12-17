import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import browser from '../src/shared/browser';
import { PlayerController } from '../src/content/player';
import { createSession } from '../src/background/state';
import { applyRemoteState, onPlayerEvent } from '../src/background/sync';
import type { PlayerEventMsg } from '../src/shared/messages';

// Media properties change synchronously; play/pause events are queued browser tasks.
// Dispatching synchronously hides the race caused by a quick second keypress.
class QueuedVideo extends EventTarget {
  paused = false;
  ended = false;
  currentTime = 42;
  playbackRate = 1;
  readyState = 4;
  duration = 120;
  eventDelay = 0;
  playFailure: DOMException | null = null;
  deferPlay = false;
  private pendingPlayReject: ((reason: DOMException) => void) | null = null;
  beforeEvent = () => {};

  private queueEvent(action: 'play' | 'pause'): void {
    setTimeout(() => {
      this.beforeEvent();
      this.dispatchEvent(new Event(action));
    }, this.eventDelay);
  }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.pendingPlayReject?.(new DOMException('Interrupted by pause', 'AbortError'));
    this.pendingPlayReject = null;
    this.queueEvent('pause');
  }

  play(): Promise<void> {
    if (this.playFailure) return Promise.reject(this.playFailure);
    if (this.paused) {
      this.paused = false;
      this.queueEvent('play');
    }
    if (this.deferPlay) return new Promise((_resolve, reject) => { this.pendingPlayReject = reject; });
    return Promise.resolve();
  }
}

function setup(paused = false): { controller: PlayerController; video: QueuedVideo } {
  const video = new QueuedVideo();
  video.paused = paused;
  const controller = new PlayerController();
  // Attach the real controller to a controlled media element without starting DOM polling.
  (controller as unknown as { attach(v: HTMLVideoElement): void }).attach(video as unknown as HTMLVideoElement);
  vi.mocked(browser.runtime.sendMessage).mockClear();
  return { controller, video };
}

function events(): PlayerEventMsg[] {
  return vi.mocked(browser.runtime.sendMessage).mock.calls
    .map(([message]) => message as PlayerEventMsg)
    .filter((message) => message.kind === 'player-event');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('location', { hostname: 'video.example' });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { querySelector: () => null }));
  vi.spyOn(browser.runtime, 'sendMessage').mockResolvedValue(undefined);
  vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('rapid playback changes', () => {
  it('sends a local resume immediately after applying a remote pause', async () => {
    const { controller, video } = setup();
    controller.applyRemote('pause', 42, true);
    await vi.advanceTimersByTimeAsync(0);
    await video.play();
    await vi.advanceTimersByTimeAsync(0);
    expect(events().map(({ action }) => action)).toEqual(['play']);
    expect(video.paused).toBe(false);
  });

  it('preserves both local pause/resume edges inside the former remote gate', async () => {
    const { controller, video } = setup(true);
    controller.applyRemote('play', 42, false);
    await vi.advanceTimersByTimeAsync(0);
    video.pause();
    await vi.advanceTimersByTimeAsync(0);
    await video.play();
    await vi.advanceTimersByTimeAsync(0);
    expect(events().map(({ action, paused }) => ({ action, paused }))).toEqual([
      { action: 'pause', paused: true },
      { action: 'play', paused: false },
    ]);
  });

  it('keeps each queued local event consistent when pause and play happen in one task', async () => {
    const { video } = setup();
    video.pause();
    await video.play();
    await vi.advanceTimersByTimeAsync(0);
    expect(events().map(({ action, paused }) => ({ action, paused }))).toEqual([
      { action: 'pause', paused: true },
      { action: 'play', paused: false },
    ]);
  });

  it('consumes each remote playback echo even when events arrive after 400 ms', async () => {
    const { controller, video } = setup();
    video.eventDelay = 600;
    controller.applyRemote('pause', 42, true);
    controller.applyRemote('play', 42, false);
    await vi.advanceTimersByTimeAsync(600);
    expect(events()).toEqual([]);
    expect(video.paused).toBe(false);
  });

  it('does not arm an echo for a remote pause that changes nothing', async () => {
    const { controller, video } = setup(true);
    controller.applyRemote('pause', 42, true);
    await video.play();
    video.pause();
    await vi.advanceTimersByTimeAsync(0);
    expect(events().map(({ action }) => action)).toEqual(['play', 'pause']);
  });

  it('does not echo remote technical-hold pause/resume events', async () => {
    const { controller, video } = setup();
    video.eventDelay = 600;
    controller.applyBufferControl(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(video.paused).toBe(true);
    controller.applyBufferControl(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(video.paused).toBe(false);
    expect(events()).toEqual([]);
  });

  it('still blocks remote play while a peer technical hold is active', async () => {
    const { controller, video } = setup();
    controller.applyBufferControl(true);
    controller.applyRemote('play', 42, false);
    await vi.advanceTimersByTimeAsync(0);
    expect(video.paused).toBe(true);
    expect(events()).toEqual([]);
  });

  it('does not treat an aborted remote play as an autoplay-policy failure', async () => {
    const { controller, video } = setup(true);
    video.playFailure = new DOMException('Playback interrupted by pause', 'AbortError');
    controller.applyRemote('play', 42, false);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(browser.runtime.sendMessage).mock.calls).toEqual([]);
    video.playFailure = null;
    await video.play();
    await vi.advanceTimersByTimeAsync(0);
    expect(events().map(({ action }) => action)).toEqual(['play']);
  });

  it('suppresses an already-queued remote play event when a following pause aborts its promise', async () => {
    const { controller, video } = setup(true);
    video.deferPlay = true;
    controller.applyRemote('play', 42, false);
    controller.applyRemote('pause', 42, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(video.paused).toBe(true);
    expect(vi.mocked(browser.runtime.sendMessage).mock.calls).toEqual([]);
  });

  it('retries blocked remote playback without broadcasting a local echo', async () => {
    const { controller, video } = setup(true);
    video.playFailure = new DOMException('Autoplay denied', 'NotAllowedError');
    controller.applyRemote('play', 42, false);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(browser.runtime.sendMessage).mock.calls[0][0]).toMatchObject({ kind: 'notice' });
    video.playFailure = null;
    document.dispatchEvent(new Event('pointerdown'));
    await vi.advanceTimersByTimeAsync(0);
    expect(video.paused).toBe(false);
    expect(events()).toEqual([]);
  });

  it('cancels a blocked remote resume when a newer remote pause arrives', async () => {
    const { controller, video } = setup(true);
    video.playFailure = new DOMException('Autoplay denied', 'NotAllowedError');
    controller.applyRemote('play', 42, false);
    await vi.advanceTimersByTimeAsync(0);
    controller.applyRemote('pause', 42, true);
    video.playFailure = null;
    document.dispatchEvent(new Event('pointerdown'));
    await vi.advanceTimersByTimeAsync(0);
    expect(video.paused).toBe(true);
    expect(events()).toEqual([]);
  });

  it('ignores a late autoplay rejection after a newer pause in the same task', async () => {
    const { controller, video } = setup(true);
    video.playFailure = new DOMException('Autoplay denied', 'NotAllowedError');
    controller.applyRemote('play', 42, false);
    controller.applyRemote('pause', 42, true);
    await vi.advanceTimersByTimeAsync(0);
    video.playFailure = null;
    document.dispatchEvent(new Event('keydown'));
    await vi.advanceTimersByTimeAsync(0);
    expect(video.paused).toBe(true);
    expect(vi.mocked(browser.runtime.sendMessage).mock.calls).toEqual([]);
  });
});

describe('background playback forwarding', () => {
  it('keeps two peers converged through rapid toggles after a remote pause', async () => {
    const first = setup();
    const second = setup(true);
    const sessions = [createSession(1), createSession(2)];
    const players = [first, second];
    let sender = 0;
    players.forEach(({ video }, index) => { video.beforeEvent = () => { sender = index; }; });
    sessions.forEach((session, index) => {
      session.connected = true;
      session.ws = { send: (json: string) => {
        const state = JSON.parse(json);
        setTimeout(() => applyRemoteState(sessions[1 - index], state), 10);
      } } as unknown as WebSocket;
    });
    vi.mocked(browser.runtime.sendMessage).mockImplementation(((message: PlayerEventMsg) => {
      if (message.kind === 'player-event') onPlayerEvent(sessions[sender], message, 0);
      return Promise.resolve();
    }) as typeof browser.runtime.sendMessage);
    vi.mocked(browser.tabs.sendMessage).mockImplementation(((tabId: number, message: {
      kind: string; action: 'play' | 'pause'; currentTime: number; paused: boolean; rate?: number;
    }) => {
      if (message.kind === 'apply') players[tabId - 1].controller.applyRemote(
        message.action, message.currentTime, message.paused, message.rate,
      );
      return Promise.resolve();
    }) as typeof browser.tabs.sendMessage);

    applyRemoteState(sessions[0], { type: 'STATE', action: 'pause', currentTime: 42, paused: true, ts: 1 });
    await vi.advanceTimersByTimeAsync(25);
    expect(players.map(({ video }) => video.paused)).toEqual([true, true]);

    await first.video.play();
    await vi.advanceTimersByTimeAsync(25);
    expect(players.map(({ video }) => video.paused)).toEqual([false, false]);
    first.video.pause();
    await vi.advanceTimersByTimeAsync(25);
    expect(players.map(({ video }) => video.paused)).toEqual([true, true]);
    await first.video.play();
    await vi.advanceTimersByTimeAsync(25);
    expect(players.map(({ video }) => video.paused)).toEqual([false, false]);
    expect(events().map(({ action }) => action)).toEqual(['play', 'pause', 'play']);
  });

  it('forwards a real local pause after a remote pause and local resume at the same position', () => {
    const session = createSession(1);
    const send = vi.fn();
    session.connected = true;
    session.ws = { send } as unknown as WebSocket;
    applyRemoteState(session, { type: 'STATE', action: 'pause', currentTime: 42, paused: true, ts: 1 });
    onPlayerEvent(session, { kind: 'player-event', action: 'play', currentTime: 42, paused: false, rate: 1 }, 0);
    onPlayerEvent(session, { kind: 'player-event', action: 'pause', currentTime: 42, paused: true, rate: 1 }, 0);
    expect(send.mock.calls.map(([json]) => JSON.parse(json).action)).toEqual(['play', 'pause']);
  });
});
