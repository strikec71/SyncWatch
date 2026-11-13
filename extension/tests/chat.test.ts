// Chat history retention and send throttling.

import { describe, it, expect } from 'vitest';
import { CHAT_COOLDOWN_MS, CHAT_LOG_MAX } from '../src/shared/chat';
import { appendChat, canSendChat, onSendChatMessage, onRemoteChat } from '../src/background/chat';
import { createSession } from '../src/background/state';
import type { ChatEntry } from '../src/shared/messages';

function entry(over: Partial<ChatEntry> = {}): ChatEntry {
  return { text: 'Hello', name: 'A', self: false, ts: 0, ...over };
}

describe('appendChat — capped log', () => {
  it('appends within the cap', () => {
    const log = appendChat([], entry({ text: 'a' }), CHAT_LOG_MAX);
    expect(log).toHaveLength(1);
  });

  it('drops the oldest entries once over max (keeps the newest max)', () => {
    let log: ChatEntry[] = [];
    for (let i = 0; i < CHAT_LOG_MAX + 5; i++) log = appendChat(log, entry({ text: `m${i}` }), CHAT_LOG_MAX);
    expect(log).toHaveLength(CHAT_LOG_MAX);
    expect(log[0].text).toBe('m5');                       // 0..4 dropped
    expect(log[log.length - 1].text).toBe(`m${CHAT_LOG_MAX + 4}`);
  });

  it('does not mutate the input array', () => {
    const orig: ChatEntry[] = [];
    appendChat(orig, entry(), 50);
    expect(orig).toHaveLength(0);
  });
});

describe('canSendChat — cooldown boundary', () => {
  it('blocks below the cooldown, allows at/after it', () => {
    expect(canSendChat(0, CHAT_COOLDOWN_MS - 1, CHAT_COOLDOWN_MS)).toBe(false); // 999ms
    expect(canSendChat(0, CHAT_COOLDOWN_MS, CHAT_COOLDOWN_MS)).toBe(true);      // 1000ms
    expect(canSendChat(0, CHAT_COOLDOWN_MS + 50, CHAT_COOLDOWN_MS)).toBe(true);
  });

  it('allows the very first send (lastSentAt 0, now large)', () => {
    expect(canSendChat(0, 999999, CHAT_COOLDOWN_MS)).toBe(true);
  });
});



describe('room chat delivery', () => {
  it('requires a connected session and valid bounded text', () => {
    const s = createSession(1);
    expect(onSendChatMessage(s, 'hello')).toEqual({ ok: false, error: 'chat-disconnected' });
    s.connected = true;
    expect(onSendChatMessage(s, '  ').error).toBe('chat-empty');
    expect(onSendChatMessage(s, 'x'.repeat(201)).error).toBe('chat-too-long');
    expect(s.chatLog).toEqual([]);
  });
  it('echoes only successfully sent text, then enforces cooldown', () => {
    const s = createSession(1);
    s.connected = true;
    const sent: string[] = [];
    s.ws = { send: (raw: string) => sent.push(raw) } as WebSocket;
    expect(onSendChatMessage(s, '  hello  ')).toEqual({ ok: true });
    expect(JSON.parse(sent[0])).toMatchObject({ type: 'CHAT', text: 'hello' });
    expect(s.chatLog[0]).toMatchObject({ text: 'hello', self: true });
    expect(onSendChatMessage(s, 'again').error).toBe('chat-cooldown');
    expect(sent).toHaveLength(1);
  });
  it('does not echo failed socket writes', () => {
    const s = createSession(1);
    s.connected = true;
    s.ws = { send: () => { throw new Error('closed'); } } as unknown as WebSocket;
    expect(onSendChatMessage(s, 'hello').error).toBe('chat-send-failed');
    expect(s.chatLog).toHaveLength(0);
    expect(s.lastChatSentAt).toBe(0);
  });
  it('stamps received messages locally and allows solo peers to chat', () => {
    const s = createSession(1);
    s.detached = true;
    onRemoteChat(s, { type: 'CHAT', text: 'hello', ts: -1 });
    expect(s.chatLog[0]).toMatchObject({ text: 'hello', self: false });
    expect(s.chatLog[0].ts).toBeGreaterThan(0);
  });
});
