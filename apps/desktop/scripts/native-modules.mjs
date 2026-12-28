import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { native } from './native-harness.mjs';

const board = '结构验收.canvas';
const broken = '格式异常.canvas';
const title = '验证手动新建任务';
await native(
  async ({ p, root, invoke }) => {
    const rail = p.getByRole('toolbar', { name: '工作台工具' });
    await rail.getByRole('button', { name: '设置', exact: true }).click();
    const settings = p.getByRole('dialog', { name: '设置', exact: true });
    const tabs = settings.getByRole('navigation', { name: '设置分类' }).locator('button[aria-pressed]');
    await tabs.first().waitFor();
    const count = await tabs.count();
    assert.ok(count >= 16, '设置分类缺失');
    for (let i = 0; i < count; i++) {
      const button = tabs.nth(i);
      const label = (await button.innerText()).trim();
      await button.click();
      await settings.getByRole('region', { name: label, exact: true }).waitFor();
    }
    await settings.getByRole('button', { name: '关闭设置' }).click();
    await p.getByRole('button', { name: '显示附件', exact: true }).click();
    await p.getByTitle(board, { exact: true }).first().click();
    const canvas = p.locator('.diagram');
    await canvas.getByRole('button', { name: '文本卡', exact: true }).click();
    await canvas.getByLabel('卡片文本').fill('编辑内容');
    await p.keyboard.press('Control+s');
    const file = path.join(root, board);
    for (let i = 0; i < 100 && !(await readFile(file, 'utf8')).includes('编辑内容'); i++) await pause(100);
    assert.equal(JSON.parse(await readFile(file, 'utf8')).nodes[0].text, '编辑内容');
    await p.getByTitle(broken, { exact: true }).first().click();
    await p.locator('.canvas-error').waitFor();
    assert.equal(await readFile(path.join(root, broken), 'utf8'), '{');
    await rail.getByRole('button', { name: /^任务清单/ }).click();
    await p.locator('.task-header').getByRole('button', { name: '新建任务' }).click();
    const form = p.getByRole('dialog', { name: '新建任务' });
    await form.getByPlaceholder('输入任务内容，按 Enter 保存').fill(title);
    await form.getByRole('button', { name: '保存任务', exact: true }).click();
    await form.waitFor({ state: 'hidden' });
    let created;
    for (let i = 0; i < 100; i++) {
      const page = await invoke('knowledge:tasks-page', root, null);
      created = page.items.find((task) => task.text === title);
      if (created) break;
      await pause(100);
    }
    assert.ok(created?.path, '任务索引未返回新建记录');
    assert.ok((await readFile(path.join(root, created.path), 'utf8')).includes(title), '任务未写入源文件');
    console.log('PASS', count, 'settings sections, canvas save, invalid canvas and task creation');
  },
  async ({ profile, root }) => {
    await writeFile(path.join(profile, 'workspace.json'), JSON.stringify({ root }));
    await writeFile(path.join(root, board), JSON.stringify({ nodes: [], edges: [] }));
    await writeFile(path.join(root, broken), '{');
  },
);
