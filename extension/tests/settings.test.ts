import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSettings, saveSettings, migrateSettings, DEFAULT_RELAY_URL } from '../src/shared/settings';

const storage = vi.hoisted(() => ({
  get: vi.fn(), set: vi.fn(async () => {}), remove: vi.fn(async () => {}),
}));
vi.mock('../src/shared/browser', () => ({ default: { storage: { local: storage } } }));
beforeEach(() => { storage.get.mockResolvedValue({}); });
afterEach(() => vi.clearAllMocks());

describe('settings defaults and retired feature migration', () => {
  it('starts in English regardless of browser locale', async () => {
    expect((await loadSettings()).language).toBe('en');
  });
  it('ships the official relay and migrates an empty old address', async () => {
    expect(await loadSettings()).toMatchObject({ serverUrl: DEFAULT_RELAY_URL, trustedRelayUrls: [DEFAULT_RELAY_URL] });
    storage.get.mockResolvedValue({ settings: { serverUrl: '' } });
    expect((await loadSettings()).serverUrl).toBe(DEFAULT_RELAY_URL);
  });
  it('preserves a custom relay and any supported language', async () => {
    storage.get.mockResolvedValue({ settings: { serverUrl: 'wss://custom.example', language: 'pt-BR' } });
    expect(await loadSettings()).toMatchObject({ serverUrl: 'wss://custom.example', language: 'pt-BR' });
  });
  it('preserves the explicit Russian preference and ignores removed fields', async () => {
    storage.get.mockResolvedValue({ settings: { language: 'ru', sharePresence: true, theme: 'light', deviceName: 'A' } });
    const settings = await loadSettings();
    expect(settings).toMatchObject({ language: 'ru', deviceName: 'A' });
    expect(settings).not.toHaveProperty('sharePresence');
    expect(settings).not.toHaveProperty('theme');
  });
  it('rejects unsupported locale and malformed setting types', async () => {
    storage.get.mockResolvedValue({ settings: { language: 'xx', room: 9, autoConnect: 'no', driftThreshold: NaN } });
    expect(await loadSettings()).toMatchObject({ language: 'en', room: '', autoConnect: true, driftThreshold: 2 });
  });
  it('saves only supported settings and clears obsolete identity/friend data', async () => {
    await saveSettings({ language: 'ru' });
    expect(storage.set).toHaveBeenCalledWith({ settings: expect.objectContaining({ language: 'ru' }) });
    await migrateSettings();
    expect(storage.remove).toHaveBeenCalledWith(['identity', 'friends', 'friendInbox']);
  });
});
