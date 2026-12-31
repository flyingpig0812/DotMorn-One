// Only runs with native-harness, a disposable vault and a separate WebView2 profile.
import { native } from './native-harness.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile, readFile } from 'node:fs/promises';

const filename = 'Minutes.md';
const original = [
  '# Review',
  '',
  '> 会议主题：工作安排',
  '> ',
  '> 时间：14:29 \\- 15:14（GMT\\+08）',
  '> ',
  '> 参会人：@小林@小陈',
  '> ',
  '> ',
  '',
  '> 请核对',
  '',
  'user@example.com 9~10 和 12~13，\\==literal== ==**highlight**==',
  '',
  '| \x60key|alias\x60 | Value |',
  '| --- | --- |',
  '| \x60a|b\x60 | order_item_id |',
  '| 1 | A &amp; B<br>Next |',
  '',
  '> \x60\x60\x60sql',
  "> SELECT '%%', '@somebody', '\\-';",
  '> \x60\x60\x60',
  '',
  '%%',
  'A hidden paragraph',
  '%%',
  '',
  '> [!TIP] **Check**',
  '> Note',
  '',
  'Done.',
].join('\r\n');
for (const [locale, theme, label] of [
  ['zh-CN', 'lavender', '将 @提及 显示为姓名标签'],
  ['en-US', 'light', 'Show @mentions as name badges'],
  ['zh-TW', 'dark', '將 @提及 顯示為姓名標籤'],
]) {
  process.env.DOTMORN_TEST_LOCALE = locale === 'zh-TW' ? 'zh-HK' : locale;
  await native(
    async ({ p, root }) => {
      const file = path.join(root, filename);
      assert.equal(await p.locator('html').getAttribute('lang'), locale);
      const cdp = await p.context().newCDPSession(p);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1660,
        height: 1340,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const group = p.locator('.primary-group');
      const modes = group.locator('.note-actions .segmented button');
      const select = () =>
        p
          .locator('[data-item="' + filename + '"]')
          .first()
          .click();
      await select();
      const edit = group.locator('.editor-host.live .cm-content').first();
      async function check(container, quote) {
        await container.locator('.dt-mention').first().waitFor();
        await container.locator('table td').first().waitFor();
        await container.locator('.dt-callout summary').first().waitFor();
        assert.equal(await container.locator('.dt-mention[data-initial]').count(), 2);
        assert.deepEqual(await container.locator('.dt-mention').allTextContents(), ['小林', '小陈']);
        const first = container.locator(quote).first();
        const geometry = await first.evaluate((el) => [
          getComputedStyle(el).borderLeftWidth,
          el.getBoundingClientRect().height,
        ]);
        // WebView2 snaps a CSS border down to a whole device pixel at fractional Windows DPI.
        const thickness = Number.parseFloat(geometry[0]);
        assert.ok(thickness > 2 && thickness <= 3, 'Unexpected quote border ' + geometry[0]);
        assert.ok(geometry[1] > 40 && geometry[1] < 180, 'Unexpected blank quote rows ' + geometry[1]);
        const text = await container.innerText();
        assert.ok(text.includes('14:29 - 15:14（GMT+08）'), text.slice(0, 150));
        assert.ok(text.includes('user@example.com') && text.includes('9~10 和 12~13'));
        assert.ok(text.includes('==literal==') && !text.includes('A hidden paragraph'));
        assert.match(text, /SELECT '%%', '@somebody', '\\-';/);
        assert.equal(await container.locator('table td').nth(0).textContent(), 'a|b');
        assert.equal(await container.locator('table td').nth(1).textContent(), 'order_item_id');
        assert.ok((await container.locator('table td').last().textContent()).includes('A & B'));
        assert.equal(await container.locator('.dt-callout summary').first().textContent(), 'Check');
      }
      await check(edit, '.dt-live-quote');
      assert.equal(await readFile(file, 'utf8'), original);
      await modes.nth(1).click();
      const source = group.locator('.editor-host:not(.live) .cm-content').first();
      await source.waitFor();
      assert.equal(await source.locator('.dt-mention,.dt-live-quote,.md-live-table').count(), 0);
      assert.ok((await source.innerText()).includes('GMT\\+08'));
      await modes.nth(3).click();
      await check(group.locator('.dt-reader').first(), 'blockquote');
      await modes.nth(0).click();
      await edit.locator('.dt-mention').first().waitFor();
      const prefs = p.locator('.prefs');
      const configure = async (enabled) => {
        await p.locator('[data-settings]').first().click();
        await prefs.locator('nav button').filter({ hasText: 'Markdown' }).first().click();
        const control = prefs.locator('.dt-md-options label').filter({ hasText: label }).locator('button');
        await control.waitFor();
        if ((await control.getAttribute('aria-pressed')) !== String(enabled)) await control.click();
        await prefs.locator('.modal-actions > button.primary').click();
        await prefs.waitFor({ state: 'hidden' });
      };
      await configure(false);
      await edit.locator('.dt-mention').first().waitFor({ state: 'detached' });
      assert.ok((await edit.innerText()).includes('@小林@小陈'));
      await configure(true);
      await edit.locator('.dt-mention[data-initial]').first().waitFor();
      await p.locator('[data-item="Other.md"]').first().click();
      await group.locator('.cm-content').filter({ hasText: 'Other note' }).first().waitFor();
      await select();
      await check(edit, '.dt-live-quote');
      assert.equal(await readFile(file, 'utf8'), original);
      assert.equal(await group.locator('.note-label .dirty-dot').count(), 0);
      console.log('PASS', locale, theme, 'quotes, settings, mentions, tables, code, source, read and reopen');
    },
    async ({ root, profile }) => {
      await writeFile(path.join(profile, 'appearance.json'), JSON.stringify({ theme }));
      await writeFile(path.join(profile, 'workspace.json'), JSON.stringify({ root }));
      await writeFile(path.join(root, filename), original);
      await writeFile(path.join(root, 'Other.md'), 'Other note');
    },
  );
}
