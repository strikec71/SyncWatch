import { afterEach, describe, expect, it, vi } from 'vitest';
import browser from '../src/shared/browser';
import { createSession } from '../src/background/state';
import { applyRemoteNav, onMediaSig, onNavReport } from '../src/background/nav';
import { __clearTabs, __setTabUrl } from './stubs/webextension-polyfill';

function session() {
  const s = createSession(400);
  s.connected = true;
  s.approvedOrigin = 'https://video.example';
  s.navSuspended = false;
  s.pageUrl = 'https://video.example/watch?v=1';
  const sent: unknown[] = [];
  s.ws = { send: (raw: string) => sent.push(JSON.parse(raw)) } as unknown as WebSocket;
  return { s, sent };
}
afterEach(() => { vi.restoreAllMocks(); __clearTabs(); });

describe('navigation privacy boundary', () => {
  it('never relays authentication, session, token or share query parameters', () => {
    const { s, sent } = session();
    onNavReport(s, 'https://video.example/watch?v=2&token=secret&auth=secret&session=secret&share=secret#private');
    expect(sent).toContainEqual(expect.objectContaining({ type: 'NAV', url: 'https://video.example/watch?v=2' }));
    expect(JSON.stringify(sent)).not.toContain('secret');
    expect(s.pageUrl).toBe('https://video.example/watch?v=2');
  });
  it('suspends page and player navigation after the connected tab leaves its approved origin', () => {
    const { s, sent } = session();
    onNavReport(s, 'https://mail.example/inbox?auth=secret');
    expect(s.navSuspended).toBe(true);
    expect(s.pageUrl).toBe('');
    expect(s.approvedOrigin).toBe('https://video.example');
    onMediaSig(s, 'kodik|s=1|e=2');
    expect(sent).toEqual([]);
  });
  it('never learns an approved origin from arbitrary content reports', () => {
    const s = createSession(400);
    onNavReport(s, 'https://video.example/watch?v=1');
    expect(s.approvedOrigin).toBe('');
    expect(s.pageUrl).toBe('');
    expect(s.navSuspended).toBe(true);
  });
  it.each(['https://evil.example/phishing', 'https://127.0.0.1/admin', 'http://video.example/watch', 'https://user:password@video.example/watch'])('never navigates to peer-supplied unsafe URL %s', async url => {
    const { s } = session();
    const update = vi.spyOn(browser.tabs, 'update');
    __setTabUrl(400, 'https://video.example/watch?v=1');
    await applyRemoteNav(s, { type: 'NAV', scope: 'page', url, ts: 1, from: 2 });
    expect(update).not.toHaveBeenCalled();
    expect(s.pageUrl).toBe('https://video.example/watch?v=1');
  });
  it('rechecks the actual tab origin immediately before applying a peer navigation', async () => {
    const { s } = session();
    const update = vi.spyOn(browser.tabs, 'update');
    __setTabUrl(400, 'https://mail.example/inbox?token=secret');
    await applyRemoteNav(s, { type: 'NAV', scope: 'page', url: 'https://video.example/watch?v=2', ts: 1, from: 2 });
    expect(update).not.toHaveBeenCalled();
    expect(s.navSuspended).toBe(true);
    expect(s.pageUrl).toBe('');
  });
  it('also rejects player-selection commands if the actual tab left its approved origin', async () => {
    const { s } = session();
    __setTabUrl(400, 'https://mail.example/inbox');
    await applyRemoteNav(s, { type: 'NAV', scope: 'player', sig: 'kodik|s=1|e=2', ts: 1, from: 2 });
    expect(s.expectedSig).toBeNull();
    expect(s.navSuspended).toBe(true);
  });
  it('applies same-origin video navigation with private parameters removed', async () => {
    const { s } = session();
    const update = vi.spyOn(browser.tabs, 'update');
    __setTabUrl(400, 'https://video.example/watch?v=1');
    await applyRemoteNav(s, { type: 'NAV', scope: 'page', url: 'https://video.example/watch?v=2&auth=secret#private', ts: 1, from: 2 });
    expect(update).toHaveBeenCalledWith(400, { url: 'https://video.example/watch?v=2' });
    expect(s.expectedNav).toBe('https://video.example/watch?v=2');
  });
});
