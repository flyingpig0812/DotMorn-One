// Run on Windows with the local Tauri build. This records WebView2 directly.
// No mock UI, user vault, personal AI client, or remote account is needed.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { native } from '../native-harness.mjs';
import { example } from './fixtures.mjs';
import { scenes } from './scenes.mjs';
import { locales } from '../../../../tools/docs/media.mjs';

const repo = path.resolve(import.meta.dirname, '../../../..');
const exe = path.join(repo, 'target/release/dotmorn-one.exe');
const media = path.join(repo, '.verify/docs-media');
const [lang, ...subset] = process.argv.slice(2);
assert.ok([...locales, 'both'].includes(lang), 'Use en-US, zh-CN or both');
await fs.access(exe);
process.chdir(path.join(repo, 'apps/desktop'));
process.argv[2] = exe;
const languages = lang === 'both' ? locales : [lang];
const groups = subset.length ? subset : Object.keys(scenes);
for (const group of groups) assert.ok(Object.hasOwn(scenes, group), group);
for (const locale of languages) {
  process.env.DOTMORN_TEST_LOCALE = locale;
  const out = path.join(media, locale);
  await fs.mkdir(out, { recursive: true });
  const strings = {};
  for (const module of ['tasks', 'editor', 'settings', 'mcp', 'navigation']) {
    strings[module] = JSON.parse(await fs.readFile('src/i18n/locales/' + locale + '/' + module + '.json', 'utf8'));
  }
  for (const group of groups) {
    const data = example(locale);
    console.log('Capture', locale, group);
    try {
      await native(
        async ({ p, invoke, root: parent, profile }) => {
          const root = path.join(parent, data.studio);
          const cdp = await p.context().newCDPSession(p);
          const resize = async (width, height) => {
            await cdp.send('Emulation.setDeviceMetricsOverride', {
              width,
              height,
              deviceScaleFactor: 1,
              mobile: false,
            });
            await wait(400);
          };
          await resize(1440, 900);
          const q = (s) => p.locator(s).first();
          const click = async (s) => q(s).click();
          const item = (name) => '[data-item="' + name + '"]';
          const open = async (name, ext = 'md') => {
            await click(item(name + '.' + ext));
            if (ext === 'md') await q('.primary-group .cm-content').waitFor();
            await wait(400);
          };
          const theme = async (id) => {
            await click('.theme-trigger');
            await p
              .locator('.theme-menu [role=menuitemradio]')
              .nth(['system', 'light', 'dark', 'lavender'].indexOf(id))
              .click();
            await p.waitForFunction((t) => document.documentElement.dataset.theme === t, id);
          };
          const settings = async (name) => {
            await click('[data-settings]');
            await q('.prefs').waitFor();
            if (name) await p.locator('.prefs nav button').filter({ hasText: name }).first().click();
            await wait(490);
          };
          const shot = async (name, area, hover = false) => {
            if (!hover) await p.mouse.move(3, 3);
            await wait(370);
            const file = path.join(out, name + '.png');
            const box = typeof area === 'string' ? await q(area).boundingBox() : area;
            if (area) assert.ok(box, 'Missing surface for ' + name);
            const clip = box
              ? {
                  x: Math.ceil(box.x),
                  y: Math.ceil(box.y),
                  width: Math.floor(box.width),
                  height: Math.floor(box.height),
                }
              : null;
            const visible = await p.evaluate(
              (b) => {
                const text = [];
                const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                while (walk.nextNode()) {
                  const n = walk.currentNode;
                  if (
                    !n.nodeValue.trim() ||
                    !n.parentElement.checkVisibility({ opacityProperty: true, visibilityProperty: true })
                  )
                    continue;
                  const r = document.createRange();
                  r.selectNode(n);
                  const a = r.getBoundingClientRect();
                  if (
                    a.width &&
                    a.height &&
                    a.x < b.x + b.width &&
                    a.right > b.x &&
                    a.y < b.y + b.height &&
                    a.bottom > b.y
                  )
                    text.push(n.nodeValue);
                }
                for (const input of document.querySelectorAll('input,textarea,select')) {
                  const a = input.getBoundingClientRect();
                  if (
                    a.width &&
                    a.height &&
                    a.x < b.x + b.width &&
                    a.right > b.x &&
                    a.y < b.y + b.height &&
                    a.bottom > b.y
                  )
                    text.push(
                      input instanceof HTMLSelectElement
                        ? input.selectedOptions[0]?.textContent
                        : input.value || input.placeholder,
                    );
                }
                return text.join(' ');
              },
              clip || { x: 0, y: 0, width: 1440, height: 900 },
            );
            if (
              /(?:^|\s)[a-z]:[\\/]|\.codex[\\/]|dotmorn-test-|[\w.-]+@[\w.-]+\.[a-z]{2,}|Bearer\s+\S+|(?:sk|ghp|github_pat)[-_][\w-]{12,}/i.test(
                visible,
              )
            )
              throw Error('Unexpected path or private text on ' + name);
            if (locale === 'en-US') {
              const zh = visible
                .replaceAll('简体中文', '')
                .replaceAll('繁體中文', '')
                .match(/\p{Script=Han}+/gu);
              assert.ok(!zh, 'Unexpected Chinese text in English capture ' + name);
            }
            await p.screenshot({ path: file, animations: 'disabled', scale: 'css', ...(clip ? { clip } : {}) });
            console.log('  ' + name);
          };
          const movie = (title, clip) => {
            let n = 0;
            return async (hover = false) => shot(title + '-' + n++, clip, hover);
          };
          await q(item(data.release + '.md')).waitFor();
          await p.waitForFunction((lang) => document.documentElement.lang === lang, locale);
          await wait(630);
          assert.equal(await q('.vault-label .workspace-name').innerText(), data.studio);
          if ((await q('.navigation-heading button').getAttribute('aria-expanded')) === 'false')
            await click('.navigation-heading button');
          const grip = await q('.sidebar-grip.left').boundingBox();
          if (grip) {
            const x = grip.x + grip.width / 2,
              y = grip.y + grip.height / 2;
            await p.mouse.move(x, y);
            await p.mouse.down();
            await p.mouse.move(x + 42, y, { steps: 9 });
            await p.mouse.up();
            await wait(250);
          }
          const ctx = {
            p,
            invoke,
            root,
            profile,
            locale,
            data,
            strings,
            q,
            open,
            click,
            settings,
            theme,
            shot,
            movie,
            resize,
          };
          await scenes[group](ctx);
        },
        (env) => data.prepare(env, group),
      );
    } catch (e) {
      console.error('Failed', locale, group, e.message.split('\n').slice(0, 5).join(' '));
      process.exitCode = 1;
    }
  }
}
