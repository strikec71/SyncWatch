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
export function resetChatSession(s: Session, chatSessionId = ''): void {
  s.chatSessionId = chatSessionId;
  s.chatLog = [];
  s.lastChatSentAt = 0;
}

function pushChat(s: Session, entry: ChatEntry): void {
  s.chatLog = appendChat(s.chatLog, entry, CHAT_LOG_MAX);
  const msg: ChatPushMsg = { kind: 'chat', entry, chatSessionId: s.chatSessionId };
  sendToOverlays(s, msg);
}

type ChatSendResult = { ok: true } | { ok: false; error: string };

/** Echo v2 messages only after acceptance. Legacy relays have no chat receipt. */
export function onSendChatMessage(s: Session, raw: unknown): ChatSendResult | Promise<ChatSendResult> {
  if (!s.connected || s.protocolVersion === 0) return { ok: false, error: 'chat-disconnected' };
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: 'chat-empty' };
  if (raw.length > CHAT_TEXT_MAX) return { ok: false, error: 'chat-too-long' };
  const text = normalizeChatText(raw);
  const now = Date.now();
  if (!canSendChat(s.lastChatSentAt, now, CHAT_COOLDOWN_MS)) return { ok: false, error: 'chat-cooldown' };
  const message: ChatMessage = { type: 'CHAT', text, ts: now };
  const entry: ChatEntry = { text, name: s.deviceName || 'You', self: true, ts: now };
  const chatSessionId = s.chatSessionId;
  if (s.protocolVersion === 2) {
    return new Promise(resolve => {
      if (!sendWire(s, message, receipt => {
        if (s.chatSessionId !== chatSessionId) resolve({ ok: false, error: 'chat-disconnected' });
        else if (!receipt) resolve({ ok: false, error: 'commandUnconfirmed' });
        else if (receipt.status !== 'applied') {
          resolve({ ok: false, error: receipt.code === 'RATE_LIMITED' ? 'chat-cooldown' : 'chat-send-failed' });
        } else {
          pushChat(s, entry);
          resolve({ ok: true });
        }
      })) {
        resolve({ ok: false, error: 'chat-send-failed' });
        return;
      }
      s.lastChatSentAt = now;
      noteActivity(s);
    });
  }
  if (!sendWire(s, message)) return { ok: false, error: 'chat-send-failed' };
  s.lastChatSentAt = now;
  noteActivity(s);
  pushChat(s, { ...entry, legacyUnconfirmed: true });
  return { ok: true };
}
export function onRemoteChat(s: Session, msg: ChatMessage): void {
  if (!isValidChatText(msg.text)) return;
  noteActivity(s);
  pushChat(s, { text: msg.text, name: peerName(s, msg.from), self: false, ts: Date.now() });
}
