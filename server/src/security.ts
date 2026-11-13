/** Transport limits apply before JSON parsing and across every client message type. */
export const MAX_WIRE_BYTES = 16_384;
export const MESSAGE_BURST = 40;
export const MESSAGE_REFILL_PER_SECOND = 10;
export const JOIN_DEADLINE_MS = 10_000;
export const REAP_INTERVAL_MS = 15_000;
export const STALE_PEER_MS = 120_000;
export const TRUSTED_ROOM_HEADER = 'x-syncwatch-room';

export interface MessageBudget { tokens: number; updatedAt: number; }
export function createMessageBudget(now: number): MessageBudget {
  return { tokens: MESSAGE_BURST, updatedAt: now };
}

/** Constant memory; clock rollback neither grants tokens nor extends the refill window. */
export function takeMessageToken(budget: MessageBudget, now: number): boolean {
  const elapsed = Math.max(0, now - budget.updatedAt);
  budget.tokens = Math.min(MESSAGE_BURST, budget.tokens + elapsed * MESSAGE_REFILL_PER_SECOND / 1000);
  budget.updatedAt = Math.max(budget.updatedAt, now);
  if (budget.tokens < 1) return false;
  budget.tokens -= 1;
  return true;
}

const encoder = new TextEncoder();
export function oversizedText(raw: string): boolean {
  // Avoid allocating an encoding of an already oversized JS string.
  return raw.length > MAX_WIRE_BYTES || encoder.encode(raw).byteLength > MAX_WIRE_BYTES;
}

/** Reject numeric values which are syntactically finite but unsafe for media/date APIs. */
export function validClientNumbers(message: object): boolean {
  const value = message as Record<string, unknown>;
  if (typeof value.currentTime === 'number' && (value.currentTime < 0 || value.currentTime > Number.MAX_SAFE_INTEGER)) return false;
  if (typeof value.rate === 'number' && (value.rate < 1 / 16 || value.rate > 16)) return false;
  if (typeof value.ts === 'number' && (value.ts < 0 || value.ts > 8_640_000_000_000_000)) return false;
  for (const key of ['to', 'target'] as const) {
    if (value[key] !== undefined && (!Number.isSafeInteger(value[key]) || (value[key] as number) <= 0)) return false;
  }
  return true;
}

export function securityHeaders(initial?: HeadersInit): Headers {
  const headers = new Headers(initial);
  headers.set('referrer-policy', 'no-referrer');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('x-frame-options', 'DENY');
  headers.set('content-security-policy', "default-src 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'");
  return headers;
}

async function hashInline(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return `'sha256-${btoa(String.fromCharCode(...bytes))}'`;
}

/** Hash the exact shipped inline sources; no unsafe-inline allowance or HTML rewriting. */
export async function htmlSecurityHeaders(html: string): Promise<Headers> {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(match => match[1]);
  const [scriptHashes, styleHashes] = await Promise.all([
    Promise.all(scripts.map(hashInline)), Promise.all(styles.map(hashInline)),
  ]);
  const headers = securityHeaders({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  headers.set('content-security-policy', [
    "default-src 'none'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'none'",
    `script-src ${scriptHashes.length ? scriptHashes.join(' ') : "'none'"}`,
    `style-src ${styleHashes.length ? styleHashes.join(' ') : "'none'"}`,
    "script-src-attr 'none'", "style-src-attr 'none'",
  ].join('; '));
  return headers;
}
