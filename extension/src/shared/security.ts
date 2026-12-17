/** URL policy shared by the background and extension-owned settings UI. */
const EXACT_LOOPBACK_AUTHORITY = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const VIDEO_QUERY_KEYS = new Set(['v', 'id', 'video', 'episode', 'season', 'ep', 's', 'e']);
const BRIGHTCOVE_IFRAME_PATH = /^\/[0-9]{1,20}\/[A-Za-z0-9-]{1,80}_[A-Za-z0-9-]{1,80}\/index\.html$/;
const PRIVATE_PATH = /\/(?:login|logout|auth|oauth2?|callback|reset|reset-password|password|account|settings|billing|checkout|admin|invite|share)(?:\/|$)/i;

/** Literal IP addresses and local DNS names are never remote navigation destinations. */
export function isPublicHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host.includes(':') || /^[\d.]+$/.test(host)) return false;
  if (host === 'home.arpa' || host.endsWith('.home.arpa')) return false;
  return !/(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp)$/.test(host);
}

function parseUrl(raw: unknown): { url: URL; text: string } | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  const text = raw.trim();
  if (!text || /[\u0000-\u0020\u007f\\]/.test(text)) return null;
  try {
    const url = new URL(text);
    if (url.username || url.password || (text.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i)?.[1] ?? '').includes('@')) return null;
    return { url, text };
  } catch { return null; }
}

/** Relay origins are WSS; plain WS is allowed only for an exact loopback development host. */
export function normalizeRelayUrl(raw: unknown): string | null {
  const parsed = parseUrl(raw);
  if (!parsed) return null;
  const { url, text } = parsed;
  if (url.pathname !== '/' || url.search || url.hash) return null;
  const authority = text.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i)?.[1] ?? '';
  const loopback = EXACT_LOOPBACK_AUTHORITY.test(authority);
  if (url.protocol !== 'wss:' && !(url.protocol === 'ws:' && loopback)) return null;
  if (!loopback && !isPublicHostname(url.hostname)) return null;
  return url.origin;
}

/** Only public HTTPS page identities, with known video query keys and no credentials/fragments. */
export function normalizeNavigationUrl(raw: unknown): string | null {
  const parsed = parseUrl(raw);
  if (!parsed) return null;
  const { url } = parsed;
  if (url.protocol !== 'https:' || !isPublicHostname(url.hostname) || PRIVATE_PATH.test(url.pathname)) return null;
  url.hash = '';
  const safe = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (VIDEO_QUERY_KEYS.has(key) && /^[A-Za-z0-9_-]{1,80}$/.test(value) && !safe.has(key)) safe.set(key, value);
  }
  // Brightcove's standard iframe URL identifies the video by its numeric catalog ID.
  if (url.origin === 'https://players.brightcove.net' && BRIGHTCOVE_IFRAME_PATH.test(url.pathname)) {
    const videoIds = url.searchParams.getAll('videoId');
    if (videoIds.length === 1 && /^[0-9]{1,20}$/.test(videoIds[0])) safe.set('videoId', videoIds[0]);
  }
  safe.sort();
  url.search = safe.toString();
  return url.href;
}

/** A settings page is trusted only when both the extension id and its exact resource URL match. */
export function isSettingsSender(sender: { id?: string; url?: string }, extensionId: string, settingsUrl: string): boolean {
  if (!extensionId || sender.id !== extensionId || typeof sender.url !== 'string') return false;
  try {
    const url = new URL(sender.url);
    url.hash = '';
    return url.href === settingsUrl;
  } catch { return false; }
}
