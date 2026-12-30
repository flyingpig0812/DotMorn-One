import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  anchors,
  changelog,
  checkCategories,
  checkReadme,
  checkRelease,
  inspectAsset,
  mediaFor,
  sections,
  targets,
} from './docs/validate.mjs';
import { locales, screenshots, demos } from './docs/media.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file) => readFileSync(path.resolve(root, file), 'utf8').replaceAll('\r\n', '\n');
const current = JSON.parse(read('apps/desktop/package.json')).version;
const [flag, version, ...extra] = process.argv.slice(2);
assert.ok(
  !flag || (flag === '--release' && version === current && !extra.length),
  'Usage: node tools/check-docs.mjs [--release ' + current + ']',
);

let localLinks = 0;
function document(file) {
  const text = read(file);
  for (const link of targets(text)) {
    if (/^https:\/\//.test(link)) continue;
    const [part, fragment] = decodeURIComponent(link).split('#');
    const target = path.resolve(root, path.dirname(file), part || path.basename(file));
    const rel = path.relative(root, target);
    assert.ok(!rel.startsWith('..') && !path.isAbsolute(rel) && existsSync(target), file + ' missing ' + link);
    if (fragment) assert.ok(anchors(read(target)).has(fragment), file + ' missing anchor ' + link);
    localLinks++;
  }
  return text;
}

const assets = new Map();
const logs = locales.map((locale) => {
  const en = locale === 'en-US';
  const suffix = en ? '_EN.md' : '.md';
  checkReadme(document('README' + suffix), locale);
  for (const file of mediaFor(locale)) {
    const key = path.basename(file);
    const bytes = readFileSync(path.join(root, file));
    const size = inspectAsset(file, bytes);
    assert.ok(size[0] >= 400 && size[1] >= 240, file + ' too small');
    if (en) {
      const original = assets.get(key);
      assert.deepEqual(size, original.size, key + ' localized dimensions');
      assert.ok(!original.bytes.equals(bytes), key + ' reuses the Chinese asset');
    } else assets.set(key, { bytes, size });
  }
  const log = document('CHANGELOG' + suffix);
  assert.ok(targets(log).includes(en ? 'CHANGELOG.md' : 'CHANGELOG_EN.md'), 'Missing changelog language switch');
  return changelog(log, en);
});
assert.deepEqual([...logs[0].keys()], [...logs[1].keys()], 'Changelog version order mismatch');
const files = readdirSync(path.join(root, 'docs/releases')).filter((name) => /^v\d+\.\d+\.\d+\.md$/.test(name));
assert.ok(files.includes('v' + current + '.md'), 'Missing release notes for current version');
assert.equal(files.length, logs[0].size, 'Release notes and changelog versions differ');
for (const file of files) {
  const id = file.slice(1, -3);
  const parts = logs.map((log) => log.get(id));
  assert.ok(parts.every(Boolean), 'Missing changelog entry for ' + id);
  const draft = checkRelease(document('docs/releases/' + file), id, version === id);
  assert.equal(parts[0].split('\n')[0].includes('未发布'), draft, id + ' Chinese draft status');
  assert.equal(parts[1].split('\n')[0].includes('Unreleased'), draft, id + ' English draft status');
  checkCategories(parts, id);
  if (version === id) assert.ok(!draft, 'Selected release is a draft');
}
checkCategories(sections(document('docs/releases/template.md')));
sections(document('docs/releases/unreleased.md'));
sections(document('docs/development/bilingual-docs.md'));
console.log(
  'PASS',
  locales.join(' / '),
  screenshots.length + ' PNG + ' + Object.keys(demos).length + ' GIF per locale,',
  files.length + ' bilingual versions,',
  localLinks + ' local links,',
  version ? 'release v' + version : 'working tree',
);
