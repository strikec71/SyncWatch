import { describe, it, expect, vi } from 'vitest';
import worker, { type Env } from '../src/index';

describe('room route boundary', () => {
  const request = (path: string) => new Request(`https://relay.example${path}`);
  function environment() {
    const fetch = vi.fn(async () => new Response('forwarded'));
    const idFromName = vi.fn((name: string) => name);
    return { env: { ROOM: { idFromName, get: () => ({ fetch }) } } as unknown as Env, idFromName, fetch };
  }
  it.each(['/room/' + 'A'.repeat(21), '/room/a%20b', '/room/%2F', '/room/%E0%A4%A', '/room/one/extra'])('rejects %s before allocating a room', async (path) => {
    const { env, idFromName } = environment();
    expect((await worker.fetch(request(path), env)).status).toBe(400);
    expect(idFromName).not.toHaveBeenCalled();
  });
  it('forwards valid custom room codes without changing case', async () => {
    const { env, idFromName, fetch } = environment();
    expect((await worker.fetch(request('/room/Movie_2-Z'), env)).status).toBe(200);
    expect(idFromName).toHaveBeenCalledWith('Movie_2-Z');
    expect(fetch).toHaveBeenCalledOnce();
  });
  it('applies the same limits to named invitation pages', async () => {
    const { env, idFromName } = environment();
    expect((await worker.fetch(request('/r/' + 'A'.repeat(21)), env)).status).toBe(400);
    expect((await worker.fetch(request('/r/Movie_2'), env)).status).toBe(200);
    expect(idFromName).not.toHaveBeenCalled();
  });
});

describe('public utility pages', () => {
  const env = {} as Env;
  const html = async (path: string, headers?: HeadersInit) => (await worker.fetch(new Request(`https://relay.example${path}`, { headers }), env)).text();

  it.each(['/join', '/r/Movie_2', '/privacy'])('defaults %s to English and exposes the language selector', async (path) => {
    const page = await html(path, { 'accept-language': 'ru' });
    expect(page).toContain('<html lang="en" dir="ltr">');
    expect(page).toContain('<option value="en"');
    expect(page).toContain('<option value="ru"');
    expect(page).toContain('<option value="en" lang="en" selected>English</option>');
    expect(page).toContain('data-copy-language="ru" hidden');
  });
  it.each(['/join?lang=ru', '/r/Movie_2?lang=ru', '/privacy?lang=ru'])('renders %s in Russian when selected', async (path) => {
    const page = await html(path);
    expect(page).toContain('<html lang="ru" dir="ltr">');
    expect(page).toContain('data-copy-language="en" hidden');
    expect(page).toContain('<option value="ru" lang="ru" selected>Русский</option>');
  });
  it('falls back to English for unsupported locale codes', async () => {
    expect(await html('/privacy?lang=xx')).toContain('<html lang="en" dir="ltr">');
  });
  it('explains the pending invitation without claiming a successful connection', async () => {
    const page = await html('/r/Movie_2');
    expect(page).toContain('<code dir="ltr">Movie_2</code>');
    expect(page).toContain('Check its panel for your connection status.');
    expect(page).toContain('https://github.com/strikec71/SyncWatch/blob/HEAD/CLAUDE.md');
    expect(page).not.toContain('chrome.google.com/webstore/detail/');
    expect(page).not.toContain('подключаюсь к комнате');
  });
  it('documents chat, navigation and temporary storage with no retired social features', async () => {
    const page = await html('/privacy');
    expect(page).toContain('Chat messages of up to 200 characters');
    expect(page).toContain('video page URL');
    expect(page).toContain('temporary extension memory');
    expect(page).not.toContain('presence');
    expect(page).not.toContain('список друзей');
    expect(page).not.toContain('sharePresence');
  });
});
