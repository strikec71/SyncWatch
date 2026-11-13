import { describe, it, expect } from 'vitest';
import { captionLifetime } from '../src/content/chat-bubbles';

describe('caption reading time', () => {
  it('keeps brief messages readable for at least four seconds', () => {
    expect(captionLifetime('Hi')).toBeGreaterThanOrEqual(4000);
  });
  it('gives longer messages more reading time with a finite upper limit', () => {
    expect(captionLifetime('a'.repeat(150))).toBeGreaterThan(captionLifetime('a'.repeat(60)));
    expect(captionLifetime('a'.repeat(10000))).toBeLessThanOrEqual(14000);
  });
  it('does not give astral characters twice the reading time', () => {
    expect(captionLifetime('😀'.repeat(100))).toBe(captionLifetime('a'.repeat(100)));
  });
});
