// WebView2 integration with a disposable profile. No installed AI client is used.
import { native } from './native-harness.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

for (const locale of ['zh-CN', 'zh-TW', 'en-US']) {
  process.env.DOTMORN_TEST_LOCALE = locale === 'zh-TW' ? 'zh-HK' : locale;
  const strings = JSON.parse(
    await readFile(path.join(import.meta.dirname, '../src/i18n/locales', locale, 'mcp.json')),
  );
  const cnFile = (profile) => path.join(profile, 'test-home/.qoder-cn/settings.json');
  const original = '{"theme":"example","mcpServers":{"other":{}}}';
  await native(
    async ({ p, root, invoke, profile }) => {
      await p.locator('[data-item="fixture.md"]').waitFor();
      const req = (op, data = {}) => invoke('mcp:manage', { op, ...data });
      const state = await req('save', { policy: { root, enabled: true, rights: ['notes'], allow: [], deny: [] } });
      assert.ok(state.ready && state.toolCount > 0);
      const options = { action: 'install', names: ['Codex'] };
      const token = (await req('preview', options)).reports[0].token;
      await req('apply', { ...options, tokens: [token] });
      await p.locator('[data-settings]').first().click();
      await p.locator('.prefs nav button').filter({ hasText: strings.mcpAiTools }).first().click();
      const mcp = p.locator('.prefs .mcp');
      const row = (name) =>
        mcp.locator('.mcp-client').filter({ has: p.locator('label', { hasText: new RegExp('^' + name + '$') }) });
      await row('Codex').waitFor();
      assert.equal(await row('Codex').locator('input').count(), 0);
      assert.equal(await row('Codex').locator('.mcp-state').innerText(), strings.configured);
      assert.equal(await mcp.locator('.mcp-head [role=switch]').isChecked(), true);
      const more = mcp.locator('.mcp-discovery');
      await more.locator('summary').click();
      await more.locator('input').fill('trae');
      assert.equal(await more.locator('li').count(), 2);
      assert.equal(await more.locator('li').first().locator('small').innerText(), strings.profileFound);
      assert.equal(await more.locator('li').last().locator('small').innerText(), strings.notFound);
      assert.equal(await more.locator('button').count(), 0);
      await more.locator('input').fill('Lingma');
      assert.equal(await more.locator('li').count(), 1);
      await more.locator('summary').click();
      const check = row('Qoder CN').locator('.selection-check');
      const css = await check.evaluate((el) => [getComputedStyle(el).width, getComputedStyle(el).height]);
      assert.equal(css[0], css[1]);
      assert.equal(await row('Qoder CN IDE').locator('input').count(), 0);
      await check.focus();
      await p.keyboard.press('Space');
      assert.ok(await check.isChecked());
      assert.equal(await readFile(cnFile(profile), 'utf8'), original);
      await mcp.getByRole('button', { name: strings.configureSelected }).click();
      const preview = mcp.locator('section.mcp-card');
      await preview.waitFor();
      assert.equal(await preview.locator('pre').count(), 1);
      assert.equal(await readFile(cnFile(profile), 'utf8'), original);
      await preview.locator('button.primary').click();
      await row('Qoder CN').locator('.configured').waitFor();
      assert.equal(await row('Qoder CN').locator('input').count(), 0);
      assert.equal(await row('Qoder CN').locator('.mcp-state .connected').count(), 0);
      const saved = JSON.parse(await readFile(cnFile(profile), 'utf8'));
      assert.equal(saved.theme, 'example');
      assert.deepEqual(saved.mcpServers.other, {});
      assert.deepEqual(saved.mcpServers['dotmorn-one'].args, ['--stdio']);
      assert.deepEqual((await req('status')).sessions, []);
      const cdp = await p.context().newCDPSession(p);
      for (const width of [1380, 880]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width,
          height: 840,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const overflow = await mcp
          .locator('.mcp-client-line')
          .evaluateAll((rows) => rows.some((r) => r.scrollWidth > r.clientWidth + 1));
        assert.equal(overflow, false);
      }
      await p.locator('.prefs header button').last().click();
    },
    async ({ root, profile }) => {
      await writeFile(path.join(profile, 'workspace.json'), JSON.stringify({ root }));
      await writeFile(path.join(root, 'fixture.md'), 'test');
      await mkdir(path.dirname(cnFile(profile)), { recursive: true });
      await writeFile(cnFile(profile), original);
      await mkdir(path.join(profile, 'test-home/.trae-cn'), { recursive: true });
    },
  );
  console.log('PASS MCP settings', locale, 'checkbox, read-only discovery, write confirmation and widths');
}
