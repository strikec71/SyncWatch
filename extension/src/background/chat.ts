import type { ChatMessage } from '../shared/protocol';
import type { ChatEntry, ChatPushMsg } from '../shared/messages';
import { CHAT_COOLDOWN_MS, CHAT_LOG_MAX, CHAT_TEXT_MAX, normalizeChatText, isValidChatText } from '../shared/chat';
import { type Session, sendWire, noteActivity, peerName } from './state';
import { sendToOverlays } from './roster';

export function canSendChat(lastSentAt: number, now: number, cooldownMs: number): boolean {
  return now - lastSentAt >= cooldownMs;
}
export function appendChat(log: ChatEntry[], entry: ChatEntry, max: number): ChatEntry[] {
  return [...log, entry].slice(-max);
}
function pushChat(s: Session, entry: ChatEntry): void {
  s.chatLog = appendChat(s.chatLog, entry, CHAT_LOG_MAX);
  const msg: ChatPushMsg = { kind: 'chat', entry };
  sendToOverlays(s, msg);
}

/** A successful response means the socket accepted the message; only then echo it locally. */
export function onSendChatMessage(s: Session, raw: unknown): { ok: boolean; error?: string } {
  if (!s.connected) return { ok: false, error: 'chat-disconnected' };
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: 'chat-empty' };
  if (raw.length > CHAT_TEXT_MAX) return { ok: false, error: 'chat-too-long' };
  const text = normalizeChatText(raw);
  const now = Date.now();
  if (!canSendChat(s.lastChatSentAt, now, CHAT_COOLDOWN_MS)) return { ok: false, error: 'chat-cooldown' };
  if (!sendWire(s, { type: 'CHAT', text, ts: now })) return { ok: false, error: 'chat-send-failed' };
  s.lastChatSentAt = now;
  noteActivity(s);
  pushChat(s, { text, name: s.deviceName || 'You', self: true, ts: now });
  return { ok: true };
}
export function onRemoteChat(s: Session, msg: ChatMessage): void {
  if (!isValidChatText(msg.text)) return;
  noteActivity(s);
  pushChat(s, { text: msg.text, name: peerName(s, msg.from), self: false, ts: Date.now() });
}
