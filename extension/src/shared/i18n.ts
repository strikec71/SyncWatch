import { DICTIONARIES } from './locale-data';
import type { TranslationKey } from './locale-data';
import { normalizeLanguage } from './languages';
import type { Language } from './languages';
export { LANGUAGES, isLanguage, normalizeLanguage, languageDirection } from './languages';
export type { Language } from './languages';
let language: Language = 'en';
export function isolateText(value: string): string { return `\u2068${value}\u2069`; }
export function getLanguage(): Language { return language; }
export function setLanguage(value: Language): void { language = normalizeLanguage(value); }
/** Explicit locale keeps background tasks and concurrent Worker requests independent. */
export function translate(locale: Language, key: string, vars: Record<string, string | number> = {}): string {
  const dictionaries = DICTIONARIES[normalizeLanguage(locale)] as Record<string, string>;
  const english = DICTIONARIES.en as Record<string, string>;
  const alias = Object.hasOwn(ERROR_KEYS, key) ? ERROR_KEYS[key] : key;
  const value = Object.hasOwn(dictionaries, alias) ? dictionaries[alias] : Object.hasOwn(english, alias) ? english[alias] : key;
  // Isolate participant-provided values so RTL names cannot reorder surrounding UI.
  return value.replace(/\{(\w+)\}/g, (_, name: string) => isolateText(String(name === 'name' && !vars[name] ? translate(locale, 'participant') : vars[name] ?? '')));
}
const ERROR_KEYS: Record<string, string> = { RELAY_NOT_APPROVED:'relayNotApproved', INVALID_MESSAGE:'error', UNAUTHORIZED:'error', SETTINGS_FAILED:'error', PRIVATE_CHAT_CAPACITY:'error' };
export function t(key: string, vars: Record<string, string | number> = {}): string { return translate(language, key, vars); }

/** Translate legacy runtime notices at the UI boundary; user messages are never translated. */
export function translateNotice(text: string): string {
  if (Object.hasOwn(DICTIONARIES.en, text) || Object.hasOwn(ERROR_KEYS, text)) return t(text);
  const exact: Record<string, TranslationKey> = {
    'Соединение потеряно — переподключаюсь…': 'connectionLost',
    'Соединение зависло — переподключаюсь…': 'interrupted',
    'Не задан адрес сервера': 'serverRequired', 'Не задан код комнаты': 'codeRequired',
    'У вас реклама — партнёр ждёт': 'ownAd', 'Ваша реклама закончилась': 'ownAdEnded',
    'Реклама у партнёра закончилась': 'adEnded',
    'Автовоспроизведение заблокировано — кликните по странице или нажмите ▶': 'playbackPermission',
    'Управляет хост — плеер выровнен по комнате. Право можно получить кнопкой «Запросить управление»': 'hostControls',
    'Не удалось переключить серию/озвучку за партнёром — такой опции нет в вашем плеере, остаёмся на текущей': 'selectionUnavailable',
    'Простой дольше 6 ч — соединение приостановлено, продолжится при просмотре': 'idleSuspended',
    'Перешли на страницу комнаты': 'followingRoom',
  };
  if (Object.hasOwn(exact, text)) return t(exact[text]);
  const rules: Array<[RegExp, TranslationKey, string[]]> = [
    [/^Подключено к комнате «(.+)»$/s, 'joinedRoom', ['room']],
    [/^(.*) подключился\(-ась\)$/s, 'participantJoined', ['name']],
    [/^(.*) отключился\(-ась\)$/s, 'participantLeft', ['name']],
    [/^(.*) продолжил\(а\) воспроизведение$/s, 'participantResumed', ['name']],
    [/^(.*) поставил\(а\) на паузу$/s, 'paused', ['name']],
    [/^(.*) перемотал\(а\) на (.+)$/s, 'participantSeek', ['name','time']],
    [/^(.*) изменил\(а\) скорость (.+)$/s, 'participantRate', ['name','rate']],
    [/^(.*) смотрит рекламу — ждём$/s, 'participantAd', ['name']],
    [/^(.*) переключил\(а\) страницу — переходим…$/s, 'participantNext', ['name']],
    [/^(.*) переключил\(а\) серию\/озвучку — синхронизируем$/s, 'participantSelection', ['name']],
    [/^Перешли на страницу комнаты вслед за (.*)$/s, 'participantFollow', ['name']],
  ];
  for (const [pattern, key, names] of rules) {
    const match = text.match(pattern);
    if (match) return t(key, Object.fromEntries(names.map((name,index) => [name,match[index+1]])));
  }
  return text;
}
