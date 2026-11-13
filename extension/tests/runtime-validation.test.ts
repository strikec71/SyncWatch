import { describe, expect, it } from 'vitest';
import { parseRuntimeInput } from '../src/shared/runtime-validation';

describe('untrusted runtime input', () => {
  it.each([
    null, [], 'connect', {}, { kind: 'status', connected: true },
    { kind: 'connect', room: [] }, { kind: 'connect', room: 'x'.repeat(21) },
    { kind: 'connect', room: 'ABCDE', serverUrl: {} },
    { kind: 'set-mode', detached: 'false' }, { kind: 'set-control', action: 'grant', target: -1 },
    { kind: 'player-event', action: 'play', currentTime: NaN, paused: false },
    { kind: 'player-event', action: 'play', currentTime: 1, paused: false, rate: Infinity },
    { kind: 'player-event', action: 'seek', currentTime: -1, paused: false },
    { kind: 'buffering', buffering: true, currentTime: '1' }, { kind: 'ad', ad: 1 },
    { kind: 'beat', currentTime: 1, playing: 'yes' }, { kind: 'nav-report', url: 'x'.repeat(2049) },
    { kind: 'media-sig', sig: 'x'.repeat(513), human: 'Episode' },
    { kind: 'send-chat-message', text: 'x'.repeat(201) }, { kind: 'notice', text: 'x'.repeat(513) },
    { kind: 'private-chat-token', role: 'admin' }, { kind: 'private-chat-register', token: 'short' },
    { kind: 'approve-connection', tabId: '1', room: 'ABCDE', serverUrl: 'wss://relay.example' },
  ])('rejects malformed request %j', raw => expect(parseRuntimeInput(raw)).toBeNull());
  it('constructs an allowlisted shape and discards untrusted extra fields', () => {
    expect(parseRuntimeInput({ kind: 'connect', room: ' ABCDE ', serverUrl: 'wss://relay.example', tabId: 999, approved: true }))
      .toEqual({ kind: 'connect', room: 'ABCDE', serverUrl: 'wss://relay.example' });
    expect(parseRuntimeInput({ kind: 'player-event', action: 'pause', currentTime: 1, paused: true, from: 100 }))
      .toEqual({ kind: 'player-event', action: 'pause', currentTime: 1, paused: true });
  });
});
