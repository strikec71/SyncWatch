/** Room codes are case-sensitive ASCII letters/digits, with - and _ allowed for custom codes.
 * Trim only at UI/runtime entry; reject invalid or overlong input instead of truncating it. */
export const ROOM_CODE_MAX = 20;
export const AUTO_CODE_LENGTH = 5;
export const ROOM_CODE_PATTERN = /^[A-Za-z0-9_-]{1,20}$/;
export function normalizeRoomCode(raw: string): string { return raw.trim(); }
export function isValidRoomCode(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.length <= ROOM_CODE_MAX && raw === raw.trim() && ROOM_CODE_PATTERN.test(raw);
}

/** Unambiguous alphanumerics, sampled without modulo bias using platform crypto. */
export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const limit = 256 - (256 % alphabet.length);
  let result = '';
  while (result.length < AUTO_CODE_LENGTH) {
    const bytes = crypto.getRandomValues(new Uint8Array(AUTO_CODE_LENGTH));
    for (const byte of bytes) {
      if (byte < limit) result += alphabet[byte % alphabet.length];
      if (result.length === AUTO_CODE_LENGTH) break;
    }
  }
  return result;
}
