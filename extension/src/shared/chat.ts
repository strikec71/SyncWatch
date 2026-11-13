/** Shared chat limits enforced by the composer, background and server. */
export const CHAT_TEXT_MAX = 200;
export const CHAT_COOLDOWN_MS = 800;
/** Lower relay threshold leaves room for network arrival jitter at the client limit. */
export const CHAT_SERVER_COOLDOWN_MS = 600;
export const CHAT_LOG_MAX = 100;
export function normalizeChatText(raw: string): string { return raw.trim(); }
export function isValidChatText(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.length <= CHAT_TEXT_MAX && raw.trim().length > 0;
}
