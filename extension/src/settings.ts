import browser from './shared/browser';
import { loadSettings, saveSettings } from './shared/settings';
import { normalizeRelayUrl } from './shared/security';
import { isValidRoomCode } from './shared/room-code';
import { LANGUAGES, normalizeLanguage, languageDirection, setLanguage, getLanguage, t } from './shared/i18n';
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const result = document.getElementById('result')!;
const picker = document.getElementById('language') as HTMLSelectElement;
const button = document.getElementById('save') as HTMLButtonElement;
const params = new URLSearchParams(location.hash.slice(1));
const tabId = Number(params.get('tab'));
let resultKey = '';
let saving = false;
for (const item of LANGUAGES) {
  const option = document.createElement('option');
  option.value = item.code; option.lang = item.code; option.textContent = item.name;
  picker.append(option);
}
function localize(): void {
  const language = getLanguage();
  document.documentElement.lang = language;
  document.documentElement.dir = languageDirection(language);
  document.title = t('settingsTitle');
  picker.value = language; picker.setAttribute('aria-label', t('language'));
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n!);
  if (resultKey) result.textContent = t(resultKey);
}
void loadSettings().then(settings => {
  field('relay').value = params.get('relay') || settings.serverUrl;
  field('room').value = params.get('room') || settings.room;
  field('name').value = settings.deviceName;
  field('drift').value = String(settings.driftThreshold);
  field('auto').checked = settings.autoConnect;
  setLanguage(settings.language); localize();
});
picker.addEventListener('change', event => {
  if (!event.isTrusted) return;
  const language = normalizeLanguage(picker.value);
  setLanguage(language); localize();
  void saveSettings({ language });
});
browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) void loadSettings().then(settings => {
    setLanguage(settings.language); localize();
  });
});
document.getElementById('settings')!.addEventListener('submit', event => {
  event.preventDefault();
  if (!event.isTrusted || saving) return;
  const serverUrl = normalizeRelayUrl(field('relay').value);
  const room = field('room').value.trim(), deviceName = field('name').value.trim(), driftThreshold = Number(field('drift').value);
  if (!serverUrl || !deviceName || !Number.isFinite(driftThreshold) || driftThreshold < .1 || driftThreshold > 10 || (room && !isValidRoomCode(room))) {
    resultKey = 'settingsInvalid'; result.textContent = t(resultKey); return;
  }
  saving = true; button.disabled = true;
  void (async () => {
    const previous = await loadSettings();
    await saveSettings({ serverUrl, room, deviceName, driftThreshold, autoConnect: field('auto').checked, trustedRelayUrls: [...new Set([...previous.trustedRelayUrls, serverUrl])].slice(-32) });
    if (room && Number.isSafeInteger(tabId) && tabId > 0) {
      const response = await browser.runtime.sendMessage({ kind: 'approve-connection', tabId, room, serverUrl }) as { ok?: boolean; error?: string } | undefined;
      if (!response?.ok) throw new Error(response?.error || 'CONNECT_FAILED');
    }
    resultKey = 'settingsDone'; result.textContent = t(resultKey);
    history.replaceState(null, '', location.pathname);
  })().catch(error => {
    const key = error instanceof Error ? error.message : '';
    resultKey = ['SERVER_INVALID','ROOM_INVALID','RELAY_NOT_APPROVED','CONNECT_CANCELLED','CONNECT_FAILED','ROOM_FULL'].includes(key) ? key : 'error';
    result.textContent = t(resultKey);
  }).finally(() => { saving = false; button.disabled = false; });
});
