import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkRelease, checkReadme, inspectAsset, anchors, targets } from './validate.mjs';

const read = (name) => readFileSync(new URL('../../' + name, import.meta.url));
const text = (name) => read(name).toString().replaceAll('\r\n', '\n');
const release = text('docs/releases/v0.15.0.md');
const en = text('README_EN.md');

test('reject a Chinese screenshot or legacy shared GIF in the English README', () => {
  checkReadme(en, 'en-US');
  for (const replacement of ['screenshots/zh-CN/', 'screenshots/']) {
    assert.throws(() => checkReadme(en.replace('screenshots/en-US/', replacement), 'en-US'), /inventory/);
  }
  assert.throws(() => checkReadme(en.replace('demos/en-US/', 'demos/'), 'en-US'), /inventory/);
});

test('validate fragments and Markdown links outside fenced code samples', () => {
  const sample = '## 简体中文\n## English\n<a id="mcp"></a>\n[ok](#english)\n~~~\n[example](missing)\n~~~\n';
  assert.deepEqual([...anchors(sample)], ['简体中文', 'english', 'mcp']);
  assert.deepEqual(targets(sample), ['#english']);
});

test('reject omitted translations, categories, and mismatched downloads', () => {
  checkRelease(release, '0.15.0', true);
  for (const malformed of [
    release.split('## English')[0],
    release.replace('### 🐛 Bug Fixes', '### Fixes'),
    release.replace(/^- \*\*Tasks\*\*.*$/m, ''),
    release.replace('win-x64-Setup.exe', 'win-x64-other.exe'),
  ])
    assert.throws(() => checkRelease(malformed, '0.15.0'));
});

test('allow a draft during development but never on a tag build', () => {
  const draft = release.replace('v0.15.0\n', 'v0.15.0 · 未发布 / Unreleased\n');
  assert.equal(checkRelease(draft, '0.15.0'), true);
  assert.throws(() => checkRelease(draft, '0.15.0', true), /draft/);
  assert.throws(() => checkRelease(release + 'x'.repeat(48000), '0.15.0'), /truncates/);
});

test('retain historical sections and allow release text about draft recovery', () => {
  checkRelease(text('docs/releases/v0.14.0.md'), '0.14.0', true);
  const patch = text('docs/releases/v0.14.3.md');
  checkRelease(patch, '0.14.3', true);
  assert.throws(
    () => checkRelease(patch.replace('### ⚡ Improvements', 'Other changes'), '0.14.3'),
    /Expected heading/,
  );
});

test('reject truncated image files and incorrect GIF frame counts', () => {
  for (const file of ['screenshots/en-US/overview-light.png', 'demos/en-US/links.gif']) {
    const bytes = read('docs/assets/' + file);
    assert.doesNotThrow(() => inspectAsset(file, bytes));
    assert.throws(() => inspectAsset(file, bytes.subarray(0, -1)));
    if (file.endsWith('gif')) assert.throws(() => inspectAsset('mcp.gif', bytes), /frame count/);
  }
});
