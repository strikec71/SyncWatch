import { afterEach, describe, expect, it } from 'vitest';
import { DICTIONARIES } from '../src/shared/locale-data';
import { LANGUAGES, getLanguage, setLanguage, t, translate, translateNotice, normalizeLanguage, languageDirection } from '../src/shared/i18n';
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
afterEach(() => setLanguage('en'));
describe('complete runtime localization', () => {
  it.each(LANGUAGES)('$code has every nonempty key and exactly the source placeholders', ({ code }) => {
    const dictionary = DICTIONARIES[code];
    expect(Object.keys(dictionary).sort()).toEqual(Object.keys(DICTIONARIES.en).sort());
    for (const key of Object.keys(DICTIONARIES.en) as Array<keyof typeof dictionary>) {
      expect(dictionary[key].trim(), `${code}.${key}`).not.toBe('');
      expect(placeholders(dictionary[key]), `${code}.${key}`).toEqual(placeholders(DICTIONARIES.en[key]));
      expect(dictionary[key], `${code}.${key}`).not.toMatch(/\b(?:TODO|TRANSLATE|FIXME)\b/);
    }
    expect(Array.from(dictionary.extensionDescription).length).toBeLessThanOrEqual(132);
  });
  it.each(LANGUAGES)('$code translates UI and dynamic legacy notices with participant names preserved', ({ code }) => {
    setLanguage(code);
    expect(getLanguage()).toBe(code);
    expect(t('settings')).toBe(DICTIONARIES[code].settings);
    const name = '李明 / ليلى';
    expect(translateNotice(`${name} подключился(-ась)`)).toBe(t('participantJoined', { name }));
    expect(translateNotice('Подключено к комнате «Movie_2»')).toBe(t('joinedRoom', { room: 'Movie_2' }));
    expect(translateNotice('Соединение зависло — переподключаюсь…')).toBe(t('interrupted'));
    expect(t('RELAY_NOT_APPROVED')).toBe(t('relayNotApproved'));
    expect(translateNotice('This is arbitrary chat content')).toBe('This is arbitrary chat content');
  });
  it('localizes multiline and unnamed peer notices without leaking the internal Russian template', () => {
    setLanguage('ja');
    expect(translateNotice('A\nB подключился(-ась)')).toBe(t('participantJoined', { name: 'A\nB' }));
    expect(translateNotice(' подключился(-ась)')).toBe(t('participantJoined', { name: t('participant') }));
    expect(translate('en','participantSeek',{name:'A',time:0})).toContain('\u20680\u2069');
  });
  it('keeps explicit translations independent for concurrent server/background consumers', () => {
    setLanguage('ru');
    expect(translate('de','settings')).toBe(DICTIONARIES.de.settings);
    expect(getLanguage()).toBe('ru');
    expect(translate('en','__proto__')).toBe('__proto__');
    expect(translate('en','missing-key')).toBe('missing-key');
  });
  it('isolates dynamic values and handles RTL without changing the saved locale', () => {
    expect(normalizeLanguage('ar')).toBe('ar');
    expect(languageDirection('ar')).toBe('rtl');
    expect(languageDirection('zh-TW')).toBe('ltr');
    expect(normalizeLanguage('xx')).toBe('en');
    expect(translate('ar','paused',{name:'Alice'})).toContain('\u2068Alice\u2069');
  });
});
