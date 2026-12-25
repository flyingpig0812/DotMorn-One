import { fixture, until } from './save-fixture.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { chooseTheme } from './choose-theme.mjs';
const f = await fixture(),
  out = process.argv[3];
let client;
try {
  const p = await f.launch();
  console.log('launched');
  const btn = (name) => f.button(name, p);
  const click = (name) => btn(name).click();
  const screen = async (name) => {
    const prefs = p.getByRole('dialog', { name: '设置', exact: true });
    assert.equal(await prefs.locator('.pref-body > div').evaluate((el) => el.scrollWidth - el.clientWidth), 0);
    if (out) await prefs.screenshot({ path: path.join(out, name + '.png'), scale: 'css' });
  };
  for (const theme of ['深色', '浅色', '浅紫']) {
    await chooseTheme(p, theme);
    await p.keyboard.press('Control+,');
    await click('MCP 与 AI 工具');
    await p.getByLabel('启用服务', { exact: true }).waitFor();
    await screen({ 深色: 'dark', 浅色: 'light', 浅紫: 'lavender' }[theme]);
    await click('取消');
  }
  await f.note('查询优化').click();
  await p.keyboard.press('Control+,');
  await click('MCP 与 AI 工具');
  const check = p.getByLabel('启用服务', { exact: true });
  assert.equal(await check.isChecked(), false);
  await check.check();
  await click('应用 MCP 设置');
  await btn('应用 MCP 设置').waitFor({ state: 'hidden' });
  await click('测试服务');
  await p.getByText(/服务可用，已授权/).waitFor();
  await click('检测客户端');
  const rows = p.locator('.mcp-client');
  await rows.first().waitFor();
  assert.equal(await rows.count(), 6);
  for (const box of await rows.locator('input').all()) await box.check();
  await screen('clients');
  await p.getByRole('button', { name: /批量配置/ }).click();
  await click('确认配置');
  await until(
    async () =>
      (await p.locator('.mcp-client small').allTextContents()).filter((t) => t === '已配置').length === 6,
    '六客户端配置',
  );
  const state = await p.evaluate(() => window.desktop.mcp({ op: 'detect' }));
  assert.ok(state.reports.every((r) => r.file.startsWith(f.profile)));
  await p.locator('.pref-body > div').evaluate((el) => (el.scrollTop = 0));
  assert.match(await p.locator('.mcp [role=status]').innerText(), /6 个客户端已配置/);
  await screen('configured');
  await click('管理 Codex');
  await click('恢复备份');
  await click('确认恢复');
  await until(
    async () =>
      (await p.locator('.mcp-client small').allTextContents()).filter((t) => t === '已配置').length === 5,
    '撤销 Codex',
  );
  await click('访问权限');
  await click('日常助手模式');
  await click('应用 MCP 设置');
  await btn('应用 MCP 设置').waitFor({ state: 'hidden' });
  await p.locator('.pref-body > div').evaluate((el) => (el.scrollTop = 0));
  await screen('permissions');
  await click('保存设置');
  client = new Client({ name: 'DotMorn One QA', version: '1' });
  await client.connect(
    new StdioClientTransport({ command: path.join(f.profile, 'MCP', 'DotMornOne.Mcp.exe'), args: ['--stdio'] }),
  );
  const call = (name, args) => client.callTool({ name, arguments: args });
  await f.edit('未保存的编辑');
  await p.waitForTimeout(200);
  const denied = await call('notes_append', { path: '查询优化.md', text: '冲突内容' });
  assert.equal(denied.isError, true, JSON.stringify(denied));
  await p.keyboard.press('Control+s');
  await until(async () => (await f.read('查询优化')).includes('未保存的编辑'), '保存');
  assert.equal((await call('notes_create', { path: '通过 AI 新建.md', text: '来自 MCP' })).isError, false);
  await f.note('通过 AI 新建').waitFor();
  await call('projects_create', { name: '项目测试' });
  await call('tasks_create', { text: '联调检查', project: '项目测试' });
  await p
    .getByRole('button', { name: /^任务清单/ })
    .first()
    .click();
  await btn('项目 项目测试').waitFor();
  await p.keyboard.press('Control+,');
  await click('MCP 与 AI 工具');
  await click('调用记录');
  await p.locator('.mcp-client').filter({ hasText: 'notes_create' }).waitFor();
  await p.locator('.pref-body > div').evaluate((el) => (el.scrollTop = 0));
  await screen('logs');
  await check.uncheck();
  await click('应用 MCP 设置');
  await btn('应用 MCP 设置').waitFor({ state: 'hidden' });
  assert.equal((await call('tasks_list', {})).isError, true);
  console.log('PASS 6 clients, encrypted backup, actual session, dirty edit, refresh, audit, revoke');
} catch (e) {
  console.error(e);
  const p = f.app()?.windows()[0];
  if (p) {
    console.log(
      (
        await p
          .locator('.mcp')
          .innerText({ timeout: 900 })
          .catch(() => '')
      ).slice(0, 350),
    );
    if (out) await p.screenshot({ path: path.join(out, 'error.png') });
  }
  process.exitCode = 1;
} finally {
  await client?.close();
  await f.finish();
}
