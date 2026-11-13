import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import worker, { type Env } from '../src/index';
import { LANGUAGES, languageDirection } from '../../extension/src/shared/languages';
import { translate } from '../../extension/src/shared/i18n';

it('switches every public language in place with correct direction and preserves the invitation fragment', async () => {
  const page = await (await worker.fetch(new Request('https://relay.example/join'), {} as Env)).text();
  const script = page.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  expect(script).toBeTruthy();
  let change = () => {};
  const picker = { value: 'en', addEventListener: (_type: string, handler: () => void) => { change = handler; } };
  const label = { textContent: '' };
  const copies = LANGUAGES.map(({ code }) => ({ dataset: { copyLanguage: code }, hidden: code !== 'en' }));
  const privacy = { href: '' };
  const document = {
    documentElement: { lang: 'en', dir: 'ltr' }, title: '',
    getElementById: (id: string) => id === 'language' ? picker : label,
    querySelectorAll: () => copies, querySelector: () => privacy,
  };
  let replacedUrl = '';
  const href = 'https://relay.example/join?extra=keep#r=ABCDE&s=wss%3A%2F%2Frelay.example';
  runInNewContext(script!, { URL, document, location: { href }, history: { replaceState: (_state: unknown, _title: string, url: string) => { replacedUrl = url; } } });
  for (const { code } of LANGUAGES) {
    picker.value = code; change();
    expect(document.documentElement.lang).toBe(code);
    expect(document.documentElement.dir).toBe(languageDirection(code));
    expect(document.title).toBe('SyncWatch — ' + translate(code, 'invitationTitle'));
    expect(label.textContent).toBe(translate(code, 'language'));
    expect(copies.filter(copy => !copy.hidden).map(copy => copy.dataset.copyLanguage)).toEqual([code]);
    expect(privacy.href).toBe('/privacy?lang=' + code);
    expect(new URL(replacedUrl).hash).toBe(new URL(href).hash);
    expect(new URL(replacedUrl).searchParams.get('lang')).toBe(code);
    expect(new URL(replacedUrl).searchParams.get('extra')).toBe('keep');
  }
});

it.each(LANGUAGES)('renders $code on the server and keeps locale state independent between requests', async ({ code }) => {
  const response = await worker.fetch(new Request(`https://relay.example/r/Movie_2?lang=${code}`), {} as Env);
  const page = await response.text();
  expect(page).toContain(`<html lang="${code}" dir="${languageDirection(code)}">`);
  expect(page).toContain(`<option value="${code}" lang="${code}" selected>`);
  expect(page).toContain('<code dir="ltr">Movie_2</code>');
  expect(response.headers.get('content-security-policy')).not.toContain('unsafe-inline');
  const english = await (await worker.fetch(new Request('https://relay.example/privacy'), {} as Env)).text();
  expect(english).toContain('<html lang="en" dir="ltr">');
});
