// Упаковка локальных beta/release артефактов из dist/chrome и dist/firefox (Фаза C).
// Запуск: `npm run package` (сначала прогоняет build, затем этот скрипт).
// Итог в dist/packages/ (dist/ в .gitignore — артефакты не коммитятся):
//   syncwatch-chrome-<v>.zip   → локальная бета или отдельная публикация в Chrome Web Store
//   syncwatch-firefox-<v>.zip  → загрузка в Firefox AMO (self-distribution → подписанный .xpi)
// zip запускается с cwd=dist/<target>, чтобы manifest.json лежал в КОРНЕ архива (требование сторов).

import { execFileSync } from 'node:child_process';
import { readFile, mkdir, rm, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const extRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(extRoot, 'dist');
const outDir = join(distDir, 'packages');

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function zipTarget(target, version) {
  const srcDir = join(distDir, target);
  if (!(await exists(join(srcDir, 'manifest.json')))) {
    throw new Error(`Нет собранной сборки: ${srcDir}/manifest.json. Сначала запусти "npm run build".`);
  }
  const outZip = join(outDir, `syncwatch-${target}-${version}.zip`);
  await rm(outZip, { force: true });
  // -r рекурсивно, -X без macOS-метаданных, '.' — содержимое cwd (manifest в корне архива).
  execFileSync('zip', ['-r', '-X', outZip, '.'], { cwd: srcDir, stdio: 'inherit' });
  return outZip;
}

async function main() {
  const manifest = JSON.parse(await readFile(join(extRoot, 'manifest.json'), 'utf8'));
  const version = manifest.version;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Некорректная версия в manifest.json: ${JSON.stringify(version)}`);
  }

  await mkdir(outDir, { recursive: true });
  const label = manifest.version_name ?? version;
  if (typeof label !== 'string' || (label !== version && !new RegExp(`^${version.replaceAll('.', '\\.')}\\-beta\\.\\d+$`).test(label))) {
    throw new Error('Invalid release label: expected version or version-beta.N');
  }
  const firefoxManifest = JSON.parse(await readFile(join(distDir, 'firefox', 'manifest.json'), 'utf8'));
  const chromeManifest = JSON.parse(await readFile(join(distDir, 'chrome', 'manifest.json'), 'utf8'));
  if (chromeManifest.version !== version || firefoxManifest.version !== version || chromeManifest.version_name !== manifest.version_name) {
    throw new Error('Built manifests do not match the source version. Rebuild before packaging.');
  }
  const chromeZip = await zipTarget('chrome', label);
  const firefoxZip = await zipTarget('firefox', label);

  console.log(`\n✅ Упаковано v${label}:`);
  console.log(`   Chrome  → ${chromeZip}`);
  console.log(`   Firefox → ${firefoxZip}`);
  if (label !== version) {
    console.log('\nLocal beta only: unpack Chrome ZIP and load its folder as an unpacked extension.');
    console.log('Firefox ZIP is unsigned: use temporary loading. No store submission or server deployment is performed.');
  } else {
    console.log('\nPublication steps are documented in docs/PUBLISHING.md. Packaging does not publish.');
  }
}

main().catch((err) => {
  console.error(`✖ package: ${err.message}`);
  process.exit(1);
});
