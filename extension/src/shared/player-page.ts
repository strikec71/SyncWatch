/** Catalog/search previews are not a watch session, even if they keep a video alive. */
export function isPlayerPage(raw: string): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  const host = url.hostname.toLowerCase();
  if (/(^|\.)youtube(-nocookie)?\.com$/.test(host)) {
    return (url.pathname === '/watch' && !!url.searchParams.get('v')) ||
      /^\/(shorts|live|embed)\/[^/]+\/?$/.test(url.pathname);
  }
  // Google Search video cards/previews do not turn search results into a watch page.
  if (/^(www\.)?google\.(?:[a-z]{2,3}|com\.[a-z]{2}|co\.[a-z]{2})$/.test(host)) {
    return !['/', '/search', '/webhp', '/videohp'].includes(url.pathname.replace(/\/$/, '') || '/');
  }
  return true;
}
