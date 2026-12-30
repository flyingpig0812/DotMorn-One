// Pure checks shared by the CLI and negative tests. No application dependencies.
import assert from 'node:assert/strict';
import { demos, screenshots } from './media.mjs';

export const categories = [
  ['✨ 新功能', '✨ New Features'],
  ['⚡ 优化', '⚡ Improvements'],
  ['🐛 修复', '🐛 Bug Fixes'],
];

export function targets(markdown) {
  const prose = markdown
    .replace(/^~~~[^\n]*\n[\s\S]*?^~~~\s*$/gm, '')
    .replace(/^\x60{3}[^\n]*\n[\s\S]*?^\x60{3}\s*$/gm, '');
  const links = [...prose.matchAll(/\]\(([^()\s]+)\)|\b(?:src|href)=["']([^"']+)["']/g)];
  return links.map((match) => match[1] || match[2]);
}

export function anchors(markdown) {
  const result = new Set();
  for (const [, text] of markdown.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    result.add(
      text
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\- _]/gu, '')
        .replaceAll(' ', '-'),
    );
  }
  for (const [, id] of markdown.matchAll(/<a\s+(?:id|name)=["']([^"']+)["']/g)) result.add(id);
  return result;
}

export function mediaFor(locale) {
  return [
    ...screenshots.map((id) => 'docs/assets/screenshots/' + locale + '/' + id + '.png'),
    ...Object.keys(demos).map((id) => 'docs/assets/demos/' + locale + '/' + id + '.gif'),
  ];
}

export function checkReadme(text, locale) {
  const english = locale === 'en-US';
  const links = targets(text);
  const expected = mediaFor(locale);
  const media = links.filter((url) => /(?:screenshots|demos)\/|\.(png|gif)$/i.test(url));
  assert.deepEqual([...new Set(media)].sort(), expected.sort(), locale + ' README media inventory');
  const banner = 'docs/assets/brand/banner-' + (english ? 'en' : 'zh') + '.svg';
  assert.deepEqual(
    links.filter((url) => url.includes('/brand/')),
    [banner],
    locale + ' banner',
  );
  for (const url of [english ? 'README.md' : 'README_EN.md', english ? 'CHANGELOG_EN.md' : 'CHANGELOG.md']) {
    assert.ok(links.includes(url), locale + ' missing ' + url);
  }
  assert.doesNotMatch(text, /DotTask|星河工作室|The desktop UI shown here is in Chinese/i);
  for (const [, alt] of text.matchAll(/!\[([^\]]*)\]\(/g)) {
    assert.ok(alt.trim() && (!english || !/\p{Script=Han}/u.test(alt)), locale + ' image description');
  }
}

export function sections(text) {
  const parts = text.split(/^## (简体中文|English)\s*$/gm);
  assert.ok(
    parts.length === 5 && parts[1] === '简体中文' && parts[3] === 'English',
    'Expected one Simplified Chinese section followed by one English section',
  );
  return [parts[2].trim(), parts[4].trim()];
}

export function checkCategories(parts, version) {
  // The initial migration and updater notes have their own structure.
  if (version === '0.14.0' || version === '0.14.1') return;
  const required = version === '0.14.3' ? categories.slice(1) : categories;
  const counts = parts.map((body, i) => {
    const items = body.split(/^### (.+)$/gm);
    let last = 0;
    return required.map((pair) => {
      const name = pair[i];
      const index = items.indexOf(name);
      assert.ok(index > last && index === items.lastIndexOf(name), 'Expected heading ' + name);
      last = index;
      const lines = items[index + 1]
        .trim()
        .split('\n')
        .filter((line) => /^[-*] \S/.test(line));
      assert.ok(
        lines.length && lines.every((line) => (i ? /[a-z]{2}/i.test(line) : /\p{Script=Han}/u.test(line))),
        'Empty or untranslated list under ' + name,
      );
      return lines.length;
    });
  });
  assert.deepEqual(counts[0], counts[1], 'Different item counts across languages');
}

export function checkRelease(text, version, publishing = false) {
  const header = text.split('\n')[0];
  assert.equal(header.split(' · ')[0], '# DotMorn One v' + version, 'Version heading mismatch');
  assert.ok(text.trim().length <= 48000, 'The desktop manifest truncates notes over 48,000 characters');
  assert.doesNotMatch(text, /待填写|to be filled in|vX\.Y\.Z|\{\{download\}\}/i);
  const draft = header.includes('未发布 / Unreleased');
  if (publishing) {
    assert.doesNotMatch(header, /未发布|草稿|\b(?:draft|unreleased)\b/i, 'Cannot publish draft notes');
    assert.doesNotMatch(text, /^(?:本地草稿|Draft for the next release)/im, 'Cannot publish a draft summary');
  }
  const parts = sections(text);
  assert.match(parts[0], /\p{Script=Han}/u);
  assert.match(parts[1], /[a-z]{3}\s+[a-z]{2}/i);
  assert.ok(targets(text).includes('#english') && targets(text).includes('#简体中文'), 'Missing language links');
  // Preserve early editions' original organization. v0.14.3 had no new features.
  checkCategories(parts, version);
  const urls = parts.map((part) =>
    targets(part)
      .filter((url) => url.includes('/releases/download/'))
      .sort(),
  );
  assert.deepEqual(urls[0], urls[1], 'Different downloads across languages');
  const prefix = 'https://github.com/flyingpig0812/DotMorn-One/releases/download/v' + version + '/';
  const files = [
    'win-x64-Setup.exe',
    'win-x64.exe',
    'win-x64.zip',
    'linux-x64.deb',
    'linux-x64.AppImage',
    'source.zip',
  ].map((suffix) => 'DotMorn-One-' + version + '-' + suffix);
  if (!draft || urls[0].length) {
    assert.deepEqual(
      urls[0],
      [...files, 'SHA256SUMS.txt'].map((file) => prefix + file).sort(),
      'Missing or mismatched release packages',
    );
  }
  return draft;
}

export function changelog(text, english) {
  const entries = new Map();
  for (const part of text.split(/^## /gm).slice(1)) {
    const version = /^(\d+\.\d+\.\d+) · /.exec(part)?.[1];
    assert.ok(version && !entries.has(version), 'Invalid or duplicate changelog version');
    assert.ok(
      targets(part).includes('docs/releases/v' + version + '.md#' + (english ? 'english' : '简体中文')),
      'Missing localized release link for ' + version,
    );
    entries.set(version, part);
  }
  return entries;
}

// Decode GIF block boundaries to count frames without requiring FFmpeg in CI.
function gifFrames(bytes) {
  const table = (flag) => (flag & 128 ? 3 * (2 << (flag & 7)) : 0);
  let pos = 13 + table(bytes[10]);
  let count = 0;
  while (pos < bytes.length) {
    const kind = bytes[pos++];
    if (kind === 0x3b) return count;
    if (kind === 0x2c) {
      pos += 10 + table(bytes[pos + 8]); // descriptor, optional local palette, LZW size
      count++;
    } else if (kind === 0x21)
      pos++; // extension label
    else throw Error('Unexpected GIF block');
    while (bytes[pos]) pos += bytes[pos] + 1;
    pos++;
  }
  throw Error('Incomplete GIF');
}

export function inspectAsset(name, bytes) {
  if (name.endsWith('.png')) {
    assert.ok(bytes.length > 1024 && bytes.length <= 1024 * 1024, name + ' PNG size');
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', name + ' PNG signature');
    assert.equal(bytes.toString('ascii', 12, 16), 'IHDR', name);
    assert.equal(bytes.toString('ascii', bytes.length - 8, bytes.length - 4), 'IEND', name);
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }
  assert.ok(bytes.length > 1024 && bytes.length <= 2 * 1024 * 1024, name + ' GIF size');
  assert.equal(bytes.toString('ascii', 0, 6), 'GIF89a', name + ' GIF signature');
  assert.equal(gifFrames(bytes), demos[name.split('/').at(-1).slice(0, -4)], name + ' frame count');
  return [bytes.readUInt16LE(6), bytes.readUInt16LE(8)];
}
