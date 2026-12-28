import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { changePropertyViews, loadPropertyViews } from './reference/main/property-views.ts';
import type { NoteProperty } from '../src/shared/contracts.ts';
import { defaultPropertyView, propertyViewRows, samePropertyView } from '../src/shared/property-views.ts';

test('按笔记库保存视图、选择、更新、重命名和删除，笔记不受影响', async (t) => {
  const temporary = await mkdtemp(path.join(tmpdir(), 'MyNode-property-views-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const profile = path.join(temporary, 'profile');
  const first = path.join(temporary, '笔记库甲');
  const second = path.join(temporary, '笔记库乙');
  await mkdir(first);
  await mkdir(second);
  const note = path.join(first, '任务.md');
  await writeFile(note, '# 任务\n');
  assert.deepEqual(await loadPropertyViews(profile, first), { activeId: null, views: [] });

  const settings = { query: '任务', field: 'status', columns: ['status', 'project'], sortField: 'project', descending: true };
  const created = await changePropertyViews(profile, first, { kind: 'create', name: ' 任务视图 ', settings });
  const [view] = created.views;
  assert.equal(created.activeId, view.id);
  assert.equal(view.name, '任务视图');
  assert.deepEqual(view.settings, settings);
  assert.deepEqual(await loadPropertyViews(profile, second), { activeId: null, views: [] });
  assert.deepEqual(await readdir(first), ['任务.md']);
  await assert.rejects(changePropertyViews(profile, first, { kind: 'create', name: '任务视图', settings }), /同名/u);
  await assert.rejects(changePropertyViews(profile, first, { kind: 'create', name: '默认视图', settings }), /其他名称/u);

  const changed = { ...settings, query: '', columns: [] };
  await changePropertyViews(profile, first, { kind: 'update', id: view.id, settings: changed });
  await changePropertyViews(profile, first, { kind: 'rename', id: view.id, name: '工作清单' });
  const reopened = await loadPropertyViews(profile, first);
  assert.deepEqual(reopened, { activeId: view.id, views: [{ id: view.id, name: '工作清单', settings: changed }] });
  await changePropertyViews(profile, first, { kind: 'select', id: null });
  assert.equal((await loadPropertyViews(profile, first)).activeId, null);
  await changePropertyViews(profile, first, { kind: 'select', id: view.id });
  assert.deepEqual(await changePropertyViews(profile, first, { kind: 'delete', id: view.id }), { activeId: null, views: [] });
  assert.equal(await readFile(note, 'utf8'), '# 任务\n');
});

test('拒绝无效视图配置或笔记库内的配置目录，保留损坏的旧文件', async (t) => {
  const temporary = await mkdtemp(path.join(tmpdir(), 'MyNode-property-view-config-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const profile = path.join(temporary, 'profile');
  const vault = path.join(temporary, 'vault');
  await mkdir(vault);
  await assert.rejects(changePropertyViews(path.join(vault, 'profile'), vault,
    { kind: 'create', name: '范围检查', settings: defaultPropertyView }), /库之外/u);
  await assert.rejects(changePropertyViews(profile, vault, {
    kind: 'create', name: '列检查', settings: { ...defaultPropertyView, columns: ['name', 4] },
  }), /设置无效/u);
  await changePropertyViews(profile, vault, { kind: 'create', name: '有效配置', settings: defaultPropertyView });
  const configDirectory = path.join(profile, 'workspace-property-views');
  const [filename] = await readdir(configDirectory);
  const file = path.join(configDirectory, filename);
  await writeFile(file, '{broken file');
  await assert.rejects(changePropertyViews(profile, vault, { kind: 'select', id: null }), /现有文件已保留/u);
  assert.equal(await readFile(file, 'utf8'), '{broken file');
});

test('属性视图组合筛选、按数值排序、缺值留在最后，编辑中的行保持可见', () => {
  const notes: NoteProperty[] = [
    { title: '任务 10', path: '任务 10.md', properties: { count: 10, status: 'active' } },
    { title: '任务 2', path: '任务 2.md', properties: { count: 2, status: 'Active' } },
    { title: '任务 1', path: '任务 1.md', properties: { count: -2 } },
    { title: '其他', path: '其他.md', properties: { status: 'active' } },
  ];
  const settings = { ...defaultPropertyView, sortField: 'count' };
  const titles = (input = settings, editingPath?: string) => propertyViewRows(notes, input, editingPath).map((note) => note.title);
  assert.deepEqual(titles(), ['任务 1', '任务 2', '任务 10', '其他']);
  assert.deepEqual(titles({ ...settings, descending: true }), ['任务 10', '任务 2', '任务 1', '其他']);
  const filtered = { ...settings, query: '任务 active', field: 'status' };
  assert.deepEqual(titles(filtered), []);
  assert.deepEqual(titles({ ...filtered, query: 'ACTIVE' }, '任务 1.md'), ['任务 1', '任务 2', '任务 10', '其他']);
  assert.equal(samePropertyView({ ...settings, columns: ['a', 'b'] }, { ...settings, columns: ['b', 'a'] }), false);
  assert.equal(samePropertyView({ ...settings, columns: ['a'] }, { ...settings, columns: ['a'] }), true);
});
