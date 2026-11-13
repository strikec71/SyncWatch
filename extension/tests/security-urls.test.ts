import { describe, expect, it } from 'vitest';
import { isSettingsSender, normalizeNavigationUrl, normalizeRelayUrl } from '../src/shared/security';

describe('relay transport security', () => {
  it.each([
    ['wss://Relay.Example/', 'wss://relay.example'],
    ['wss://relay.example:443', 'wss://relay.example'],
    ['ws://localhost:8787/', 'ws://localhost:8787'],
    ['ws://127.0.0.1:8787', 'ws://127.0.0.1:8787'],
    ['ws://[::1]:8787', 'ws://[::1]:8787'],
  ])('normalizes explicitly supported relay %s', (input, output) => expect(normalizeRelayUrl(input)).toBe(output));
  it.each([
    'ws://relay.example', 'http://relay.example', 'https://relay.example',
    'wss://user:password@relay.example', 'wss://@relay.example',
    'wss://relay.example/path', 'wss://relay.example/?token=secret', 'wss://relay.example/#secret',
    'ws://localhost.evil.example', 'ws://localhost.', 'ws://127.1', 'ws://2130706433',
    'wss://router.home.arpa', 'wss://localhost.localdomain', 'wss://intranet.corp',
    'wss://192.168.1.2', 'wss://10.0.0.1', 'wss://[fd00::1]', 'wss://nas.local', 'wss://machine',
    'wss://relay.\nexample', 'wss://relay.example\\evil',
  ])('rejects unsafe relay %s', input => expect(normalizeRelayUrl(input)).toBeNull());
});

describe('navigation identity privacy', () => {
  it('retains only bounded video keys while stripping secrets and invitation fragments', () => {
    const raw = 'https://video.example/watch?v=Film_01&episode=2&auth=Bearer_secret&token=secret&key=secret&code=secret&session=secret&share=secret#syncwatch=ABCDE';
    expect(normalizeNavigationUrl(raw)).toBe('https://video.example/watch?episode=2&v=Film_01');
  });
  it('drops unbounded or structured values even under allowlisted parameter names', () => {
    expect(normalizeNavigationUrl('https://video.example/watch?id=' + 'a'.repeat(81) + '&v=good&id=ok')).toBe('https://video.example/watch?id=ok&v=good');
    expect(normalizeNavigationUrl('https://video.example/watch?id=a.b.c&episode=1/2')).toBe('https://video.example/watch');
  });
  it.each([
    'http://video.example/watch', 'https://user:pass@video.example/watch', 'https://@video.example/watch',
    'https://127.0.0.1/admin', 'https://2130706433/watch', 'https://10.1.2.3/video', 'https://192.168.1.3/watch',
    'https://[::1]/watch', 'https://[::ffff:127.0.0.1]/watch', 'https://nas.local/watch', 'https://app.localhost/watch',
    'https://intranet/watch', 'https://video.example/account/reset', 'https://video.example/oauth/callback',
    'javascript:alert(1)', 'file:///etc/passwd',
  ])('rejects unsafe navigation %s', input => expect(normalizeNavigationUrl(input)).toBeNull());
});

it('requires the exact extension settings resource and its own sender id', () => {
  const page = 'chrome-extension://own-id/settings.html';
  expect(isSettingsSender({ id: 'own-id', url: page + '#tab=1' }, 'own-id', page)).toBe(true);
  for (const sender of [
    { id: 'other-id', url: page }, { url: page },
    { id: 'own-id', url: 'https://evil.example/settings.html' },
    { id: 'own-id', url: page + '?approved=true' },
    { id: 'own-id', url: 'chrome-extension://own-id/chat.html' },
  ]) expect(isSettingsSender(sender, 'own-id', page)).toBe(false);
});
