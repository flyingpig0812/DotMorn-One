import { checkGutters } from './layout.mjs';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

async function end(p) {
  await p.locator('.primary-group .cm-line').first().click();
  await p.keyboard.press('Control+End');
}
async function save(p) {
  await p.keyboard.press('Control+s');
  await wait(780);
}
async function showTasks(p, name) {
  await p.locator('.rail-primary .rail-button').nth(1).click();
  await p.locator('.task-category').filter({ hasText: name }).first().click();
  await wait(470);
}

export const scenes = {
  async layout({ p, data, open, shot, resize }) {
    await resize(1770, 815);
    await open(data.t('春日书展', 'Spring book fair'));
    await p.waitForFunction(() => {
      const images = [...document.querySelectorAll('.dt-live-pair .dt-picture img')];
      return images.length === 2 && images.every(img => img.naturalWidth === 1200);
    });
    await checkGutters(p);
    await resize(1770, 930);
    await checkGutters(p);
    await resize(1770, 815);
    await checkGutters(p);
    await shot('image-layout', '.primary-group');
    await checkGutters(p);
  },
  async editor({ p, data, open, theme, shot, movie, click, strings, resize }) {
    await resize(1440, 960);
    await open(data.release);
    await shot('overview-lavender');
    for (const id of ['light', 'dark']) {
      await theme(id);
      await shot('overview-' + id);
    }
    await theme('lavender');
    await resize(1440, 900);
    const graph = movie('links');
    await graph();
    await click('[data-shortcut=graph] button');
    const node = p.locator('.graph-node').filter({ hasText: data.search }).first();
    await node.waitFor();
    await wait(1100);
    await shot('knowledge-graph');
    await graph();
    await node.click({ button: 'right' });
    await graph();
    await node.click();
    await p.locator('.cm-content').filter({ hasText: data.reschedule }).first().waitFor();
    await graph();
    await shot('markdown-editor');

    const sql = movie('sql');
    await theme('dark');
    await open(data.example);
    await end(p);
    await sql();
    await p.keyboard.insertText(data.sub);
    await sql();
    await p.keyboard.insertText(data.sql);
    await save(p);
    await sql();
    await p.locator('.cm-line').filter({ hasText: 'SELECT title' }).first().click();
    await sql();
    await p.getByLabel(strings.editor.codeLanguage, { exact: true }).first().selectOption('pgsql');
    await save(p);
    await sql();
    await shot('code-editor');
  },

  async notes({ p, root, data, strings, open, movie, click, q }) {
    await open(data.release);
    await end(p);
    const frame = movie('note-to-task');
    await frame();
    await p.keyboard.insertText('- [ ] ' + data.todo);
    await save(p);
    await frame();
    await showTasks(p, strings.tasks.noteTasks);
    await p.getByPlaceholder(strings.tasks.searchTasks).first().fill('SQL');
    const check = p.getByRole('checkbox', { name: new RegExp(data.todo) }).first();
    await check.waitFor();
    await frame();
    await check.click();
    await wait(800);
    await frame();
    const actual = await readFile(path.join(root, data.release + '.md'), 'utf8');
    assert.ok(actual.includes('[x] ' + data.todo), 'Task completion was not written back');
    const origins = p.locator('button.task-origin[title^="' + data.release + '.md:"]');
    if (await origins.count()) await origins.last().click();
    else await click('.rail-primary .rail-button');
    await q('.cm-content').waitFor();
    await wait(700);
    await p.keyboard.press('ArrowUp');
    await frame();
    console.log('PASS task write-back');
  },

  async planning({ p, root, data, strings, click, shot, movie }) {
    await showTasks(p, strings.tasks.allTasks);
    await shot('task-list');
    const frame = movie('plan');
    await click('.task-header .task-create');
    const input = p.getByPlaceholder(strings.tasks.enterATaskAndPressEnterTo).first();
    await input.fill(data.task);
    await frame();
    await input.press('Enter');
    await wait(750);
    const picker = p.locator('.task-view-picker button');
    await picker.nth(2).click();
    const card = p.locator('.task-card').filter({ hasText: data.task }).first();
    await card.waitFor();
    await shot('task-board');
    await frame();
    await card.dragTo(p.locator('.task-board > section').last());
    await wait(900);
    assert.equal(await p.locator('.task-card.done').filter({ hasText: data.task }).count(), 1);
    await frame();
    await picker.nth(1).click();
    await wait(600);
    await shot('task-calendar');
    await frame();
    const date = data.day(new Date().getDate() === 1 ? 1 : -1);
    const target = p.getByLabel(date, { exact: true }).first();
    await p.getByTitle(data.reschedule).first().dragTo(target);
    await wait(900);
    await target.click();
    await frame();
    const actual = await readFile(path.join(root, data.search + '.md'), 'utf8');
    assert.ok(actual.split('\n').some((row) => row.includes(data.reschedule) && row.includes(date)));
    console.log('PASS calendar write-back');
  },

  async statistics({ p, strings, click, q, shot }) {
    await showTasks(p, strings.tasks.allTasks);
    await click('.task-tools .rail-button');
    await q('.st-kpi').waitFor();
    await shot('task-statistics');
  },

  async library({ q, data, click, open, shot }) {
    const attachments = q('.tree-attachment-toggle');
    if ((await attachments.getAttribute('aria-pressed')) !== 'true') await attachments.click();
    await open(data.diagram, 'canvas');
    await q('.diagram-view').waitFor();
    await shot('canvas');
    await open(data.base, 'base');
    await q('tbody').waitFor();
    await shot('database');
    await click('[data-shortcut=attachments] button');
    await wait(650);
    await shot('attachments');
  },

  async prefs({ p, data, locale, strings, open, settings, shot, movie, click, q }) {
    await open(data.release);
    await settings();
    const appearance = movie('appearance', '.prefs');
    await appearance();
    const select = q('.prefs select:has(option[value="en-US"])');
    await select.selectOption(locale);
    await appearance();
    await shot('appearance-settings', '.prefs');
    for (const id of [1, 2, 3]) {
      await p.locator('.theme-card').nth(id).click();
      await appearance();
    }
    await p.locator('.prefs nav button').filter({ hasText: strings.settings.sync }).first().click();
    await wait(620);
    await shot('sync-settings', '.prefs');
    await click('.prefs header button');
    const clip = { x: 0, y: 0, width: 460, height: 690 };
    const sidebar = movie('sidebar', clip);
    await sidebar();
    await click('[data-more-tools]');
    await q('[data-open=properties]').hover();
    await shot('more-tools', clip, true);
    await sidebar(true);
    await click('[data-pin=properties]');
    await sidebar();
    await q('[data-shortcut=properties] button').dragTo(q('[data-shortcut=graph] button'));
    await sidebar();
    await click('.navigation-heading button');
    await sidebar();
    await click('.navigation-heading button');
    await wait(280);
    await click('[data-more-tools]');
    await click('[data-customize-rail]');
    await shot('sidebar-settings', '.prefs');
  },

  async mcp({ p, root, profile, invoke, resize, open, data, strings, settings, shot, movie }) {
    const req = (op, params = {}) => invoke('mcp:manage', { op, ...params });
    assert.ok(
      (await req('save', { policy: { enabled: true, root, allow: [], deny: [], rights: ['notes', 'tasks'] } }))
        .ready,
    );
    // Isolated examples for batch selection, an active client and a detected local profile.
    const home = path.join(profile, 'test-home');
    await mkdir(path.join(home, '.qoder-cn'), { recursive: true });
    await mkdir(path.join(home, '.trae-cn'), { recursive: true });
    await mkdir(path.join(home, '.gemini'), { recursive: true });
    await writeFile(path.join(home, '.qoder-cn', 'settings.json'), '{}');
    const options = { action: 'install', names: ['Cursor', 'Codex'] };
    const rows = (await req('preview', options)).reports;
    assert.ok(rows.length === 2 && rows.every((row) => row.file.startsWith(profile + path.sep)), 'Expected an isolated client');
    const { reports } = await req('apply', { ...options, tokens: rows.map((r) => r.token) });
    const cfg = JSON.parse(await readFile(reports[0].file, 'utf8')).mcpServers['dotmorn-one'];
    const client = new Client({ name: 'Cursor', version: '1.0.0' });
    await client.connect(new StdioClientTransport({ ...cfg, stderr: 'inherit' }));
    try {
      const { tools } = await client.listTools();
      assert.ok(!tools.some((t) => t.name === 'notes_append'));
      const today = await client.callTool({ name: 'tasks_today', arguments: {} });
      assert.ok(!today.isError && JSON.stringify(today).includes(data.search + '.md'));
      const note = await client.callTool({ name: 'notes_read', arguments: { path: data.search + '.md' } });
      assert.ok(!note.isError && JSON.stringify(note).includes(data.index));
      console.log('PASS read-only MCP');
      await resize(1400, 1140);
      await open(data.release);
      await settings(strings.mcp.mcpAiTools);
      const tabs = p.locator('.mcp-tabs');
      // The English settings navigation is 32 px wider. Center both tabs in the same frame.
      const area = { width: 792, height: 404 };
      const frame = movie('mcp', area);
      for (const [i, name] of [
        [1, 'permissions'],
        [0, 'clients'],
        [2, 'audit'],
      ]) {
        await tabs.locator('button').nth(i).click();
        const detect = p.getByRole('button', { name: strings.mcp.detectClients, exact: true });
        if (i === 0 && (await detect.isVisible())) await detect.click();
        if (i === 0) {
          const row = (name) => p.locator('.mcp-client').filter({ has: p.locator('label', { hasText: name }) }).first();
          await row('Codex').waitFor();
          assert.equal(await row('Codex').locator('input').count(), 0);
          await row('Qoder CN').locator('.selection-check').check();
          assert.equal(await p.locator('.mcp-client .selection-check:checked').count(), 1);
          assert.equal(await p.locator('.mcp-head [role=switch]').isChecked(), true);
          assert.equal(await p.locator('.mcp-discovery li').count() > 0, true);
        }
        if (i === 2) await p.locator('.mcp-client').first().waitFor();
        await wait(600);
        // Scroll without changing the DOM. Capture just this tab, excluding profile paths.
        await tabs.evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await wait(210);
        const box = await tabs.boundingBox();
        area.x = Math.round(box.x + (box.width - area.width) / 2);
        area.y = Math.floor(box.y) - 8;
        await shot('mcp-' + name, { ...area, height: [622, 244, 260][i] });
        await frame();
      }
    } finally {
      await client.close();
    }
  },
};
