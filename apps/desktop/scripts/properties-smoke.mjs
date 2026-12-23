import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const packaged = process.argv[2];
const temporary = await mkdtemp(path.join(tmpdir(), 'MyNode-properties-'));
const vault = path.join(temporary, '资料库');
const profile = path.join(temporary, 'profile');
const today = new Date().toLocaleDateString('sv-SE');
const yesterdayDate = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE');
await mkdir(vault);
const notesFile = path.join(vault, '数据库.md');
const bareFile = path.join(vault, '无属性.md');
const original = [
  '---', 'project: MyNode', 'status: active # 保留注释', 'count: 12', 'archived: false',
  'tags:', '  - sql', '  - database', 'metadata:', '  nested: true', '---',
  '# 数据库笔记', '', `- [ ] 今天截止 📅 ${today} ⏫ #项目/MyNode`,
  `- [ ] 已过期 📅 ${yesterdayDate} 🔼 #项目/MyNode`, '- [ ] 普通任务 🔽', '',
].join('\r\n');
await writeFile(notesFile, original);
await writeFile(bareFile, '# 无属性笔记\n');

function launch() {
  return electron.launch({ executablePath: packaged ? path.resolve(packaged) : require('electron'),
    args: [...(packaged ? [] : ['.']), '--user-data-dir=' + profile], timeout: 25000 });
}

let app;
try {
  app = await launch();
  let page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }); }, vault);
  await page.getByRole('button', { name: '选择文件夹' }).click();
  const rail = page.getByRole('toolbar', { name: '工作台工具' });
  await rail.getByRole('button', { name: /^任务清单/ }).click();
  const tasks = page.getByRole('region', { name: '任务清单' });
  await rail.getByRole('button',{name:'任务清单（全库 3 项未完成）'}).waitFor();
  await page.locator('.task-stats').getByText('未完成 0 项',{exact:true}).waitFor();
  await page.getByRole('navigation', { name: '任务分类' }).getByRole('button', { name: '今天到期' }).click();
  await tasks.getByRole('checkbox', { name: /今天截止/ }).waitFor();
  assert.equal(await tasks.getByRole('checkbox').count(), 1);
  await tasks.getByRole('button', { name: '已逾期', exact: true }).click();
  await tasks.getByRole('checkbox', { name: /已过期/ }).waitFor();
  await tasks.getByLabel('所属项目').selectOption('MyNode');
  await tasks.getByRole('button', { name: '未完成', exact: true }).click();
  assert.equal(await tasks.getByRole('checkbox').count(), 2);
  assert.equal(await readFile(path.join(vault, '数据库.md'), 'utf8').then((text) => text.includes('📅')), true);

  await rail.getByRole('button', { name: '笔记', exact: true }).click();
  await rail.getByRole('button', { name: '笔记属性', exact: true }).click();
  let table = page.getByRole('region', { name: '笔记属性' });
  await table.getByRole('cell', { name: 'MyNode', exact: true }).waitFor();
  await table.getByRole('cell', { name: 'active', exact: true }).waitFor();
  await table.getByRole('cell', { name: 'sql, database', exact: true }).waitFor();
  await table.getByText('无属性', { exact: true }).waitFor();
  await table.getByLabel('属性字段筛选').selectOption('status');
  assert.equal(await table.locator('tbody tr').count(), 1);
  await table.getByLabel('属性字段筛选').selectOption('');

  await table.getByRole('cell', { name: 'active', exact: true }).dblclick();
  let editor = table.getByRole('form', { name: '编辑属性 status' });
  await editor.getByLabel('属性值').fill('待复核 # SQL');
  await editor.getByRole('button', { name: '保存属性' }).click();
  await table.getByRole('cell', { name: '待复核 # SQL', exact: true }).waitFor();
  const search = table.getByRole('searchbox', { name: '搜索属性' });
  await search.fill('待复核 # SQL');
  assert.equal(await table.locator('tbody tr').count(), 1);
  await search.fill('active');
  await table.getByText('没有符合条件的笔记。', { exact: true }).waitFor();
  await search.clear();

  const bareRow = table.getByRole('row').filter({ has: page.getByText('无属性', { exact: true }) });
  await bareRow.getByRole('button', { name: '补填 status', exact: true }).dblclick();
  editor = table.getByRole('form', { name: '编辑属性 status' });
  await editor.getByLabel('属性值').fill('archived');
  await editor.getByRole('button', { name: '保存属性' }).click();
  await bareRow.getByRole('cell', { name: 'archived', exact: true }).waitFor();
  assert.equal(await readFile(bareFile, 'utf8'), '---\nstatus: "archived"\n---\n# 无属性笔记\n');

  await table.getByRole('cell', { name: '12', exact: true }).dblclick();
  editor = table.getByRole('form', { name: '编辑属性 count' });
  await editor.getByLabel('属性值').fill('不是数字');
  await editor.getByRole('button', { name: '保存属性' }).click();
  await table.getByText('请输入支持范围内的数字。', { exact: true }).waitFor();
  await editor.getByLabel('属性值').fill('24');
  await editor.getByRole('button', { name: '保存属性' }).click();
  await table.getByRole('cell', { name: '24', exact: true }).waitFor();

  await table.getByRole('cell', { name: 'false', exact: true }).dblclick();
  editor = table.getByRole('form', { name: '编辑属性 archived' });
  await editor.getByLabel('属性值').selectOption('true');
  await editor.getByRole('button', { name: '保存属性' }).click();
  await table.getByRole('cell', { name: 'true', exact: true }).waitFor();
  await table.getByRole('cell', { name: 'sql, database', exact: true }).dblclick();
  editor = table.getByRole('form', { name: '编辑属性 tags' });
  await editor.getByLabel('属性值').fill('sql, db\n备份');
  await editor.getByRole('button', { name: '保存属性' }).click();
  await table.getByRole('cell', { name: 'sql, db, 备份', exact: true }).waitFor();
  const expected = original.replace('status: active', 'status: "待复核 # SQL"').replace('count: 12', 'count: 24')
    .replace('archived: false', 'archived: true').replace('- sql\r\n  - database', '- "sql, db"\r\n  - "备份"');
  assert.equal(await readFile(notesFile, 'utf8'), expected);

  await table.getByRole('cell', { name: '复杂属性（只读）', exact: true }).dblclick();
  await table.getByText('此属性无法安全地在表格里修改，请打开原笔记编辑。', { exact: true }).waitFor();
  await table.getByRole('cell', { name: '待复核 # SQL', exact: true }).dblclick();
  editor = table.getByRole('form', { name: '编辑属性 status' });
  await editor.getByLabel('属性值').fill('审核完成');
  const external = expected.replace('status: "待复核 # SQL"', 'status: external').replace('# 数据库笔记', '# 外部编辑的标题');
  await writeFile(notesFile, external);
  await editor.getByRole('button', { name: '保存属性' }).click();
  await editor.getByRole('button', { name: '读取最新属性' }).waitFor();
  assert.equal(await editor.getByLabel('属性值').inputValue(), '审核完成');
  assert.equal(await readFile(notesFile, 'utf8'), external);
  await editor.getByRole('button', { name: '读取最新属性' }).click();
  await table.getByText('已读取最新属性，磁盘上的值为「external」。请确认后再保存。', { exact: true }).waitFor();
  assert.equal(await editor.getByLabel('属性值').inputValue(), '审核完成');
  await editor.getByRole('button', { name: '保存属性' }).click();
  await table.getByRole('cell', { name: '审核完成', exact: true }).waitFor();
  assert.equal(await readFile(notesFile, 'utf8'), external.replace('status: external', 'status: "审核完成"'));

  await table.getByRole('button', { name: /数据库/ }).click();
  await page.getByRole('tab', { name: '数据库', selected: true }).waitFor();
  await app.close();
  app = undefined;

  app = await launch();
  page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.getByRole('toolbar', { name: '工作台工具' }).getByRole('button', { name: '笔记属性', exact: true }).click();
  table = page.getByRole('region', { name: '笔记属性' });
  await table.getByRole('cell', { name: '审核完成', exact: true }).waitFor();
  await table.getByRole('cell', { name: 'archived', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(packaged ? 'Windows portable properties test passed.' : 'Electron properties test passed.');
} finally {
  await app?.close().catch(() => {});
  await rm(temporary, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 });
}
