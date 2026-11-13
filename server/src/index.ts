// Worker fetch-handler: маршрутизирует WebSocket-upgrade в Durable Object
// по room-коду из пути URL: wss://<host>/room/<code>.
// Плюс: страница-приглашение /join (back-compat), именованная /r/<slug> и GET /version.

import { Room } from './room';
import { LANGUAGES, normalizeLanguage, languageDirection, type Language } from '../../extension/src/shared/languages';
import { translate } from '../../extension/src/shared/i18n';
import type { TranslationKey } from '../../extension/src/shared/locale-data';
import { isValidRoomCode } from '../../extension/src/shared/room-code';
import { htmlSecurityHeaders, securityHeaders, TRUSTED_ROOM_HEADER } from './security';

export { Room };

export interface Env {
  ROOM: DurableObjectNamespace;
}

// Distribution metadata for /version and the signed Firefox update manifest.
// Advance only after the corresponding release and signed XPI are published.
// This is separate from the server package/source version; the current HUD has no update banner.
const VERSION = '0.2.0';

// GitHub Releases — хостинг подписанного Firefox `.xpi`. Тег релиза = `v<version>`,
// имя ассета фиксировано (его же кладёт `npm run package`). OWNER/REPO — реальный
// репозиторий (подставить при первом релизе, см. PUBLISHING.md).
const GH_REPO = 'strikec71/SyncWatch';

/** Манифест обновления Firefox (self-distribution): версия → ссылка на подписанный `.xpi`.
 *  Firefox опрашивает `update_url` из manifest.firefox.json, сверяет версию и качает `.xpi`.
 *  Чистая функция — тестируется без Worker-харнеса. */
export function firefoxUpdatesManifest(version: string): string {
  return JSON.stringify({
    addons: {
      'syncwatch@local': {
        updates: [
          {
            version,
            update_link: `https://github.com/${GH_REPO}/releases/download/v${version}/syncwatch-firefox-${version}.xpi`,
          },
        ],
      },
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean);

    // Эндпоинт версии — JSON для клиента-нотификатора (Фаза C).
    if (parts[0] === 'version') {
      return new Response(JSON.stringify({ version: VERSION, notes: '' }), {
        status: 200,
        headers: securityHeaders({ 'content-type': 'application/json; charset=utf-8' }),
      });
    }

    // Firefox-манифест автообновления (Фаза C). Указан как `update_url` в
    // manifest.firefox.json; отдаётся с нашего домена, ссылается на `.xpi` в GitHub Releases.
    if (parts[0] === 'updates.json') {
      return new Response(firefoxUpdatesManifest(VERSION), {
        status: 200,
        headers: securityHeaders({ 'content-type': 'application/json; charset=utf-8' }),
      });
    }

    // Инвайт-страница: цель для клика партнёра (Фаза 4). Сам вход выполняет
    // content-script расширения (читает #r=…&s=… из хэша); HTML — лишь оболочка и
    // фолбэк для случая, когда расширение не установлено.
    if (parts[0] === 'join') {
      return htmlPage(joinPage(null, pageLanguage(url)));
    }

    // Именованная комната /r/<slug>: та же страница, но показывает имя комнаты.
    // Идентичность комнаты по-прежнему stateless — env.ROOM.idFromName(slug).
    if (parts[0] === 'r' && parts[1]) {
      const code = decodeRoomCode(parts[1]);
      if (parts.length !== 2 || code === null) return new Response('Invalid room code', { status: 400, headers: securityHeaders() });
      return htmlPage(joinPage(code, pageLanguage(url)));
    }

    // Политика конфиденциальности: обязательный URL для Chrome Web Store / Firefox AMO.
    // Отдаётся с нашего домена по стабильной ссылке, ссылка вписывается в листинг сторов.
    if (parts[0] === 'privacy') {
      return htmlPage(privacyPage(pageLanguage(url)));
    }

    if (parts[0] !== 'room' || !parts[1]) {
      return new Response('SyncWatch signaling server', {
        status: 200,
        headers: securityHeaders({ 'content-type': 'text/plain; charset=utf-8' }),
      });
    }

    const roomCode = decodeRoomCode(parts[1]);
    if (parts.length !== 2 || roomCode === null) return new Response('Invalid room code', { status: 400, headers: securityHeaders() });
    const id = env.ROOM.idFromName(roomCode);
    const stub = env.ROOM.get(id);
    // This header is exclusively set by the trusted Worker route, never supplied
    // by a caller. Bind the socket's subsequent JOIN to its actual Durable Object.
    const headers = new Headers(request.headers);
    headers.set(TRUSTED_ROOM_HEADER, roomCode);
    return stub.fetch(new Request(request, { headers }));
  },
};

function decodeRoomCode(raw: string): string | null {
  try { const code = decodeURIComponent(raw); return isValidRoomCode(code) ? code : null; } catch { return null; }
}

async function htmlPage(body: string): Promise<Response> {
  return new Response(body, {
    status: 200,
    headers: await htmlSecurityHeaders(body),
  });
}

// HTML-экранирование для slug (идёт из URL — недоверенный вход).
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;',
  );
}

type PageLanguage = Language;
function pageLanguage(url: URL): PageLanguage { return normalizeLanguage(url.searchParams.get('lang')); }
const INSTALLATION_URL = `https://github.com/${GH_REPO}/blob/HEAD/CLAUDE.md`;

/** All public copy uses the same reviewed dictionaries as the extension. */
function publicPage(language: PageLanguage, title: TranslationKey, content: (language: Language) => string, reading = false): string {
  const titles = Object.fromEntries(LANGUAGES.map(item => [item.code, translate(item.code, title)]));
  const copies = LANGUAGES.map(item => `<div lang="${item.code}" dir="${languageDirection(item.code)}" data-copy-language="${item.code}" ${language === item.code ? '' : 'hidden'}>${content(item.code)}</div>`).join('');
  const options = LANGUAGES.map(item => `<option value="${item.code}" lang="${item.code}" ${language === item.code ? 'selected' : ''}>${item.name}</option>`).join('');
  return `<!doctype html>
<html lang="${language}" dir="${languageDirection(language)}">
<head><meta charset="utf-8"><meta name="application-name" content="SyncWatch"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark">
<title>SyncWatch — ${esc(titles[language])}</title>
<style>
:root{color-scheme:dark;--ink:#f5f6f8;--muted:#b7bdc9;--line:#3e444e}
*{box-sizing:border-box}html{background:#080a0e;color:var(--ink)}body{margin:0;font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}[hidden]{display:none!important}
::selection{background:#e4e7ed;color:#080a0e}a{color:inherit;text-underline-offset:.25em;text-decoration-thickness:1px}a:focus-visible,select:focus-visible{outline:2px solid var(--ink);outline-offset:5px}
.shell{width:min(100% - 40px,${reading ? '720px' : '520px'});margin:0 auto;padding:28px 0 48px}header{display:flex;align-items:center;justify-content:space-between;gap:20px;padding-bottom:28px;border-bottom:1px solid var(--line);flex-wrap:wrap}.brand{font-size:18px;font-weight:650;letter-spacing:-.025em}
select{font:inherit;color:inherit;background:#101216;max-width:100%;padding:8px;border:1px solid var(--line);border-radius:8px;min-height:44px}.language-label{font-size:13px;color:var(--muted);display:grid;gap:6px}
main{padding:${reading ? '36px' : 'clamp(44px,11vh,104px)'} 0 40px}h1{margin:0 0 20px;font-size:clamp(28px,6vw,36px);line-height:1.2;letter-spacing:-.03em;font-weight:600;text-wrap:balance}h2{margin:32px 0 10px;font-size:19px;line-height:1.4;font-weight:600;letter-spacing:-.015em}p{margin:0 0 18px}p,h1,h2,a{overflow-wrap:anywhere}.muted,.date{color:var(--muted)}.date{font-size:14px}
.room{display:flex;flex-wrap:wrap;align-items:center;gap:14px;margin:24px 0;padding:14px 0;border-block:1px solid var(--line)}.room span{color:var(--muted);font-size:14px}code{font:.9em/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere;direction:ltr;unicode-bidi:isolate}.room code{font-size:20px;letter-spacing:.06em}ul{padding-inline-start:22px;margin:10px 0 20px}li{padding-inline-start:3px;margin:6px 0}.action{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:9px 18px;margin:6px 0 24px;border:1px solid var(--ink);border-radius:8px;text-decoration:none;font-weight:600}footer{padding-top:20px;border-top:1px solid var(--line);font-size:14px;color:var(--muted)}footer a{display:inline-flex;align-items:center;min-height:44px}
@media(hover:hover) and (pointer:fine){.action:hover{background:#ffffff0d}a:hover{color:#fff}}.action:active{transform:scale(.98)}@media(prefers-reduced-motion:no-preference){.action{transition:transform 120ms cubic-bezier(.23,1,.32,1)}}@media(max-width:380px){.shell{width:calc(100% - 32px)}header{gap:12px}}
</style></head><body><div class="shell">
<header><span class="brand">SyncWatch</span><label class="language-label"><span id="language-label">${esc(translate(language,'language'))}</span><select id="language" aria-labelledby="language-label">${options}</select></label></header>
<main id="content">${copies}</main>
<footer><a href="/privacy?lang=${language}" data-privacy-link>${LANGUAGES.map(item => `<span data-copy-language="${item.code}" ${language === item.code ? '' : 'hidden'}>${esc(translate(item.code,'privacyTitle'))}</span>`).join('')}</a></footer>
</div><script>
(() => {
  const titles = ${JSON.stringify(titles).replace(/</g, '\u003c')};
  const labels = ${JSON.stringify(Object.fromEntries(LANGUAGES.map(item => [item.code,translate(item.code,'language')]))).replace(/</g, '\u003c')};
  const picker = document.getElementById('language');
  picker.addEventListener('change', () => {
    const language = Object.prototype.hasOwnProperty.call(titles, picker.value) ? picker.value : 'en';
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.title = 'SyncWatch — ' + titles[language];
    document.getElementById('language-label').textContent = labels[language];
    for (const item of document.querySelectorAll('[data-copy-language]')) item.hidden = item.dataset.copyLanguage !== language;
    document.querySelector('[data-privacy-link]').href = '/privacy?lang=' + language;
    // Preserve the fragment, including the invitation; never reload/repeat joining.
    const url = new URL(location.href); url.searchParams.set('lang', language);
    history.replaceState(null, '', url.href);
  });
})();
</script></body></html>`;
}
function joinPage(slug: string | null, language: PageLanguage): string {
  return publicPage(language, 'invitationTitle', locale => {
    const text = (key: TranslationKey) => esc(translate(locale,key));
    return `<h1>${text('invitationHeading')}</h1>
      ${slug ? `<p class="room"><span>${text('roomCode')}</span><code dir="ltr">${esc(slug)}</code></p>` : ''}
      <p>${text('invitationBody')}</p><p class="muted">${text('invitationMissing')}</p>
      <a class="action" href="${INSTALLATION_URL}">${text('installation')}</a><p class="muted">${text('invitationNext')}</p>`;
  });
}
function privacyPage(language: PageLanguage): string {
  return publicPage(language, 'privacyTitle', locale => {
    const text = (key: TranslationKey) => esc(translate(locale,key));
    const list = (keys: TranslationKey[]) => `<ul>${keys.map(key => `<li>${text(key)}</li>`).join('')}</ul>`;
    return `<h1>${text('privacyTitle')}</h1><p class="date">${text('privacyDate')}</p><p>${text('privacyIntro')}</p>
      <h2>${text('privacyDataHeading')}</h2>${list(['privacyDataRoom','privacyDataPlayback','privacyDataUrl','privacyDataChat','privacyDataId'])}<p>${text('privacyRelay')}</p>
      <h2>${text('privacyStorageHeading')}</h2><p>${text('privacyLocal')}</p><p>${text('privacyMemory')}</p>
      <h2>${text('privacyPermissionsHeading')}</h2>${list(['privacyStoragePermission','privacyAlarmsPermission','privacySitePermission'])}
      <h2>${text('privacyAnalyticsHeading')}</h2><p>${text('privacyAnalytics')}</p>
      <h2>${text('privacyContactHeading')}</h2><p>${text('privacyContact')} <a href="mailto:strikec71@gmail.com">strikec71@gmail.com</a>.</p>`;
  }, true);
}
