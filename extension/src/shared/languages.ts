/** BCP 47 tags used by the UI. Store folder names are mapped separately. */
export const LANGUAGES = [
  { code: 'en', name: 'English', short: 'EN' },
  { code: 'ru', name: 'Русский', short: 'RU' },
  { code: 'es', name: 'Español', short: 'ES' },
  { code: 'pt-BR', name: 'Português (Brasil)', short: 'PT-BR' },
  { code: 'de', name: 'Deutsch', short: 'DE' },
  { code: 'fr', name: 'Français', short: 'FR' },
  { code: 'ja', name: '日本語', short: '日本語' },
  { code: 'ko', name: '한국어', short: '한국어' },
  { code: 'tr', name: 'Türkçe', short: 'TR' },
  { code: 'pl', name: 'Polski', short: 'PL' },
  { code: 'uk', name: 'Українська', short: 'UK' },
  { code: 'it', name: 'Italiano', short: 'IT' },
  { code: 'id', name: 'Bahasa Indonesia', short: 'ID' },
  { code: 'vi', name: 'Tiếng Việt', short: 'VI' },
  { code: 'th', name: 'ไทย', short: 'ไทย' },
  { code: 'hi', name: 'हिन्दी', short: 'हिन्दी' },
  { code: 'ar', name: 'العربية', short: 'العربية' },
  { code: 'zh-CN', name: '简体中文', short: '简体' },
  { code: 'zh-TW', name: '繁體中文', short: '繁體' },
] as const;
export type Language = typeof LANGUAGES[number]['code'];
export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && LANGUAGES.some(item => item.code === value);
}
export function languageDirection(value: Language): 'ltr' | 'rtl' { return value === 'ar' ? 'rtl' : 'ltr'; }
export function normalizeLanguage(value: unknown): Language { return isLanguage(value) ? value : 'en'; }
