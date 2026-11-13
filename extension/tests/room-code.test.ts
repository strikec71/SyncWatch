import { describe, it, expect } from 'vitest';
import { generateRoomCode, isValidRoomCode, normalizeRoomCode } from '../src/shared/room-code';

describe('room codes', () => {
  it('generates exactly five safe unambiguous characters', () => {
    const codes = Array.from({ length: 100 }, () => generateRoomCode());
    for (const code of codes) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    expect(new Set(codes).size).toBeGreaterThan(90);
  });
  it('normalizes surrounding whitespace without truncating or changing identity', () => {
    expect(normalizeRoomCode('  Movie_2-Z  ')).toBe('Movie_2-Z');
    expect(normalizeRoomCode('a'.repeat(21))).toHaveLength(21);
  });
  it.each(['', 'a'.repeat(21), 'тест', 'a b', 'a/b', 'abc\n', 'a.b', '#room'])('rejects unsafe room %j', (code) => {
    expect(isValidRoomCode(code)).toBe(false);
  });
  it.each(['A', 'a'.repeat(20), 'Movie_2-Z'])('accepts custom room %j', (code) => {
    expect(isValidRoomCode(code)).toBe(true);
  });
});
