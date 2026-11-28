// Generate native browser metadata and store copy from the same checked UI dictionaries.
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
const root = fileURLToPath(new URL('..', import.meta.url));
const source = join(root, 'src/shared/locales');
const en = JSON.parse(await readFile(join(source, 'en.json'), 'utf8'));
const keys = Object.keys(en).sort();
const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(',');
const localeFolder = code => code.replace('-', '_');
const storeDir = resolve(root, '../docs/localization/store-listings');
await mkdir(storeDir, { recursive: true });
let count = 0;
for (const filename of (await readdir(source)).filter(file => file.endsWith('.json')).sort()) {
  const code = filename.slice(0, -5);
  const dictionary = JSON.parse(await readFile(join(source, filename), 'utf8'));
  if (JSON.stringify(Object.keys(dictionary).sort()) !== JSON.stringify(keys)) throw new Error(`${code}: translation key mismatch`);
  for (const key of keys) {
    const value = dictionary[key];
    if (typeof value !== 'string' || !value.trim() || placeholders(value) !== placeholders(en[key])) throw new Error(`${code}.${key}: empty text or invalid placeholders`);
  }
  if (Array.from(dictionary.extensionName).length > 75) throw new Error(`${code}: extension name exceeds 75 characters`);
  if (Array.from(dictionary.extensionDescription).length > 132) throw new Error(`${code}: extension description exceeds 132 characters`);
  const folder = join(root, '_locales', localeFolder(code));
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'messages.json'), JSON.stringify({
    extensionName: { message: dictionary.extensionName },
    extensionDescription: { message: dictionary.extensionDescription },
    actionTitle: { message: dictionary.actionTitle },
  }, null, 2) + '\n');
  const sections = [
    dictionary.extensionName, '', dictionary.extensionDescription, '',
    dictionary.privacyIntro, '',
    `${dictionary.create} · ${dictionary.connect} · ${dictionary.invite}`,
    `${dictionary.chat} · ${dictionary.syncMode} · ${dictionary.participants}`, '',
    dictionary.privacyRelay, '', dictionary.privacyAnalytics,
  ];
  await writeFile(join(storeDir, `${code}.txt`), sections.join('\n') + '\n');
  count++;
}
if (count !== 19) throw new Error(`Expected 19 locales, got ${count}`);
console.log(`Validated ${count} locales × ${keys.length} keys; generated native metadata and store listing copy.`);
