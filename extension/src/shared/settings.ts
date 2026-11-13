// Обёртка над browser.storage.local для пользовательских настроек.

import browser from './browser';
import { normalizeLanguage, type Language } from './languages';

export const DEFAULT_RELAY_URL = 'wss://syncwatch-signal.strikec71.workers.dev';

export interface Settings {
  /** Базовый URL сервера, например wss://syncwatch-signal.<subdomain>.workers.dev */
  serverUrl: string;
  /** Case-sensitive room identifier, 1–20 ASCII letters/digits, hyphen or underscore. */
  room: string;
  /** Допустимый рассинхрон без коррекции, секунды (Фаза 2). */
  driftThreshold: number;
  /** Автоматически подключаться при старте браузера и переподключаться при обрыве (Фаза 4). */
  autoConnect: boolean;
  /** Показывать внутристраничную панель управления (Фаза 5). */
  overlayEnabled: boolean;
  /** Имя этого устройства для списка подключённых (реальный hostname браузеру недоступен). */
  deviceName: string;
  /** Interface language; new installs always start in English. */
  language: Language;
  trustedRelayUrls: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  // Official relay works immediately; an explicitly saved custom relay stays unchanged.
  serverUrl: DEFAULT_RELAY_URL,
  room: '',
  driftThreshold: 2.0,
  autoConnect: true,
  overlayEnabled: true,
  deviceName: '', // пустое → сгенерируем при первом запуске (см. ensureDeviceName)
  language: 'en',
  trustedRelayUrls: [DEFAULT_RELAY_URL],
};

/** Сгенерировать дефолтное имя устройства из платформы + короткий суффикс. */
export function defaultDeviceName(): string {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'Mac'
    : /Android/.test(ua) ? 'Android'
    : /Linux/.test(ua) ? 'Linux'
    : 'PC';
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${os}-${suffix}`;
}

/** Вернуть имя устройства, сгенерировав и сохранив его при первом обращении. */
export async function ensureDeviceName(): Promise<string> {
  const s = await loadSettings();
  if (s.deviceName) return s.deviceName;
  const name = defaultDeviceName();
  await saveSettings({ deviceName: name });
  return name;
}

export async function loadSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get('settings');
  return sanitizeSettings(stored.settings);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await loadSettings();
  const next = sanitizeSettings({ ...current, ...patch });
  await browser.storage.local.set({ settings: next });
  return next;
}


/** Explicit allowlist drops removed friend/theme options during migration. */
function sanitizeSettings(raw: unknown): Settings {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const next = { ...DEFAULT_SETTINGS };
  for (const key of ['serverUrl', 'room', 'deviceName'] as const) {
    if (typeof value[key] === 'string') next[key] = value[key];
  }
  for (const key of ['autoConnect', 'overlayEnabled'] as const) {
    if (typeof value[key] === 'boolean') next[key] = value[key];
  }
  if (typeof value.driftThreshold === 'number' && Number.isFinite(value.driftThreshold)) {
    next.driftThreshold = Math.min(10, Math.max(0.1, value.driftThreshold));
  }
  next.trustedRelayUrls = Array.isArray(value.trustedRelayUrls) ? [...new Set([DEFAULT_RELAY_URL, ...value.trustedRelayUrls.filter((v):v is string=>typeof v==='string' && v.length<=2048)])].slice(-32) : [DEFAULT_RELAY_URL];
  // Previous builds stored an empty relay; migrate it to the official default.
  if (!next.serverUrl.trim()) next.serverUrl = DEFAULT_RELAY_URL;
  next.language = normalizeLanguage(value.language);
  return next;
}

/** Remove data belonging to the retired friend feature. */
export async function migrateSettings(): Promise<void> {
  await saveSettings({});
  await browser.storage.local.remove(['identity', 'friends', 'friendInbox']);
}
