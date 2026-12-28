import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vault } from './reference/main/vault.ts';
import { KnowledgeIndex } from './reference/main/knowledge-index.ts';
import { extractTasks } from '../src/shared/markdown-knowledge.ts';
import { extractNoteProperties } from './reference/main/note-properties.ts';
import { taskInboxPath } from '../src/shared/contracts.ts';

const source = [
  '\ufeff# 发布笔记', '', '- [ ] 核对上线清单 🌟', '  - [X] 嵌套任务', '- [ ] 核对上线清单 🌟', '',
  '> 1) [ ] 引用中的任务', '> 2.', '>    [ ] 分行的任务', '',
  '普通列表', '- 普通项目 `[ ]`',
  '', '~~~markdown', '- [ ] 围栏中的示例', '~~~',
  '', '[ ] 正文中的示例', '',
].join('\r\n');

test('从语法树定位真实任务，排除代码、普通列表和正文示例', () => {
  const tasks = extractTasks(source);
  assert.deepEqual(tasks.map(({ line, text, completed }) => [line, text, completed]), [
    [3, '核对上线清单 🌟', false], [4, '嵌套任务', true], [5, '核对上线清单 🌟', false],
    [7, '引用中的任务', false], [9, '分行的任务', false],
  ]);
  for (const task of tasks) {
    assert.match(source.slice(task.offset - 1, task.offset + 2), /^\[[ xX]\]$/);
  }
  assert.equal(extractTasks('\ufeff- [ ] 首行任务')[0].offset, 4);
});

test('任务日期、优先级和项目标记解析为筛选字段，不改变复选框位置', () => {
  const text = '- [ ] 核对 SQL 📅 2026-11-24 ⏫ #项目/数据迁移\n- [ ] 普通任务 🔽';
  const tasks = extractTasks(text);
  assert.deepEqual(tasks.map(({ text, dueDate, priority, project }) => [text, dueDate, priority, project]), [
    ['核对 SQL', '2026-11-24', 'high', '数据迁移'],
    ['普通任务', null, 'low', null],
  ]);
  assert.equal(text.slice(tasks[0].offset - 1, tasks[0].offset + 2), '[ ]');
  assert.equal(extractTasks('- [ ] 错误日期 📅 2026-02-30')[0].dueDate, null);
});

test('笔记属性解析 YAML 标量、列表和行内数组，忽略普通正文', () => {
  const source = '\ufeff---\r\nproject: MyNode\r\nstatus: active\r\ntags:\r\n  - sql\r\n  - desktop\r\nkind: [技术, 参考]\r\n---\r\n正文 project: 忽略';
  assert.deepEqual(extractNoteProperties('技术.md', '技术', source), {
    path: '技术.md', title: '技术', properties: {
      project: 'MyNode', status: 'active', tags: ['sql', 'desktop'], kind: ['技术', '参考'],
    },
  });
  assert.deepEqual(extractNoteProperties('普通.md', '普通', '# 普通\n正文').properties, {});
});

test('任务索引来自普通 Markdown，写回只改目标字符，过期位置不会写入', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-tasks-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'Templates'));
  await writeFile(path.join(directory, 'Templates', '排查.md'), '- [ ] 模板任务');
  await writeFile(path.join(directory, '发布.md'), source);
  const vault = await Vault.open(directory);
  const index = new KnowledgeIndex(vault);
  await index.refresh(await vault.list());
  const before = index.tasks();
  assert.equal(before.length, 5);
  const first = before.find((task) => task.line === 3)!;
  const second = before.find((task) => task.line === 5)!;

  await assert.rejects(vault.setTask({ ...second, root: directory + '-different', completed: true }));
  const wrong = await vault.setTask({ ...second, offset: source.indexOf('围栏'), root: vault.root, completed: true });
  assert.equal(wrong.ok, false);
  assert.equal(await readFile(path.join(directory, '发布.md'), 'utf8'), source);

  const saved = await vault.setTask({ ...second, root: vault.root, completed: true });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  const expected = source.slice(0, second.offset) + 'x' + source.slice(second.offset + 1);
  assert.equal(await readFile(path.join(directory, '发布.md'), 'utf8'), expected);
  index.record(second.path, saved.note);
  assert.equal(index.tasks().find((task) => task.line === 3)?.completed, false);
  assert.equal(index.tasks().find((task) => task.line === 5)?.completed, true);

  const latest = index.tasks().find((task) => task.line === 5)!;
  const unchecked = await vault.setTask({ ...latest, root: vault.root, completed: false });
  assert.equal(unchecked.ok, true);
  assert.equal(await readFile(path.join(directory, '发布.md'), 'utf8'), source);

  const external = '# 外部修改\r\n\r\n' + source.slice(1);
  await writeFile(path.join(directory, '发布.md'), external);
  const stale = await vault.setTask({ ...first, root: vault.root, completed: true });
  assert.equal(stale.ok, false);
  assert.equal(await readFile(path.join(directory, '发布.md'), 'utf8'), external);
  const reopened = new KnowledgeIndex(await Vault.open(directory));
  await reopened.refresh(await vault.list());
  assert.equal(reopened.tasks().find((task) => task.line === 5)?.completed, false);

  await unlink(path.join(directory, '发布.md'));
  const missing = await vault.setTask({ ...first, root: vault.root, completed: true });
  assert.deepEqual(missing, { ok: false, current: null });
});

test('手动新建任务写入带标记的 Markdown 收件箱并索引截止日期、优先级和项目', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-task-inbox-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const vault = await Vault.open(directory);
  const index = new KnowledgeIndex(vault);
  await index.refresh(await vault.list());

  const first = await vault.createInboxTask(vault.root, { text: '准备桌面任务功能', dueDate: null, priority: null, project: null });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.match(first.note.text, /^<!-- mynode-task-inbox:v1 -->\n# 任务收件箱\n\n- \[ \] 准备桌面任务功能\n$/u);
  index.record(taskInboxPath, first.note);

  const second = await vault.createInboxTask(vault.root, {
    text: '复核 SQL 脚本', dueDate: '2026-11-27', priority: 'high', project: 'MyNode/任务',
  });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  index.record(taskInboxPath, second.note);
  assert.deepEqual(index.tasks().map(({ text, dueDate, priority, project, inbox }) => [text, dueDate, priority, project, inbox]), [
    ['准备桌面任务功能', null, null, null, true],
    ['复核 SQL 脚本', '2026-11-27', 'high', 'MyNode/任务', true],
  ]);
  assert.equal(index.state().activeTaskCount, 2);
});

test('普通笔记占用收件箱路径时不覆盖，并拒绝危险任务属性', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-task-inbox-collision-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'DotMorn One 任务'));
  const original = '# 我自己的收件箱\n\n- [ ] 保留这篇笔记\n';
  await writeFile(path.join(directory, ...taskInboxPath.split('/')), original);
  const vault = await Vault.open(directory);

  await assert.rejects(vault.createInboxTask(vault.root, { text: '新任务', dueDate: null, priority: null, project: null }), /未覆盖/u);
  await assert.rejects(vault.createInboxTask(vault.root, { text: '不能\n换行', dueDate: null, priority: null, project: null }));
  await assert.rejects(vault.createInboxTask(vault.root, { text: '任务', dueDate: '2026-02-30', priority: null, project: null }));
  assert.equal(await readFile(path.join(directory, ...taskInboxPath.split('/')), 'utf8'), original);
});

test('收件箱任务编辑保留完成状态，过期修订拒绝，排序只移动独立任务行', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-task-inbox-mutations-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, '普通笔记.md'), '- [x] 普通笔记中保留的已完成任务\n');
  const vault = await Vault.open(directory);
  const index = new KnowledgeIndex(vault);
  await index.refresh(await vault.list());
  for (const text of ['任务 A', '任务 B', '任务 C']) {
    const result = await vault.createInboxTask(vault.root, { text, dueDate: null, priority: null, project: null });
    assert.equal(result.ok, true);
    if (result.ok) index.record(taskInboxPath, result.note);
  }

  let current = await vault.read(taskInboxPath);
  assert.ok(current);
  if (!current) return;
  let tasks = extractTasks(current.text);
  const outdated = { root: vault.root, path: taskInboxPath, revision: current.revision, offset: tasks[1].offset };
  const completed = await vault.setTask({ ...outdated, completed: true });
  assert.equal(completed.ok, true);
  if (!completed.ok) return;
  current = completed.note;

  const edited = await vault.editInboxTask({ ...outdated, revision: current.revision, text: '任务 B 已更新', dueDate: '2026-11-28', priority: 'medium', project: '版本/0_14' });
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  tasks = extractTasks(edited.note.text);
  assert.deepEqual(tasks.map(({ text, completed, dueDate, priority, project }) => [text, completed, dueDate, priority, project]), [
    ['任务 A', false, null, null, null],
    ['任务 B 已更新', true, '2026-11-28', 'medium', '版本/0_14'],
    ['任务 C', false, null, null, null],
  ]);

  const stale = await vault.deleteInboxTask(outdated);
  assert.equal(stale.ok, false);
  const third = tasks[2];
  const moved = await vault.moveInboxTask({ root: vault.root, path: taskInboxPath, revision: edited.note.revision, offset: third.offset, direction: 'up' });
  assert.equal(moved.ok, true);
  if (!moved.ok) return;
  index.record(taskInboxPath, moved.note);
  assert.deepEqual(index.tasks().filter((task) => task.inbox).map((task) => task.text), ['任务 A', '任务 C', '任务 B 已更新']);
  tasks = extractTasks(moved.note.text);
  assert.deepEqual(tasks.map(({ text }) => text), ['任务 A', '任务 C', '任务 B 已更新']);

  const firstMove = await vault.moveInboxTask({ root: vault.root, path: taskInboxPath, revision: moved.note.revision, offset: tasks[0].offset, direction: 'up' });
  assert.equal(firstMove.ok, true);
  if (!firstMove.ok) return;
  assert.equal(firstMove.note.text, moved.note.text);
  const remove = await vault.deleteInboxTask({ root: vault.root, path: taskInboxPath, revision: firstMove.note.revision, offset: tasks[2].offset });
  assert.equal(remove.ok, true);
  if (!remove.ok) return;
  assert.deepEqual(extractTasks(remove.note.text).map(({ text }) => text), ['任务 A', '任务 C']);
  assert.equal(await readFile(path.join(directory, '普通笔记.md'), 'utf8'), '- [x] 普通笔记中保留的已完成任务\n');
});

test('收件箱可按目标位置重排同名任务并保留非任务行，过期落点不写入', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-task-inbox-reorder-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inbox = path.join(directory, ...taskInboxPath.split('/'));
  await mkdir(path.dirname(inbox));
  const first = '- [ ] 同名任务 📅 2099-12-31 #项目/甲';
  const middle = '- [x] 中间任务 ⏫';
  const last = '- [ ] 同名任务 🔽 #项目/乙';
  const markdown = (a: string, b: string, c: string) =>
    ['<!-- mynode-task-inbox:v1 -->', '# 任务收件箱', '', a, '', '<!-- 保留说明 -->', '', b, c].join('\r\n');
  const original = markdown(first, middle, last);
  await writeFile(inbox, original);
  const vault = await Vault.open(directory);
  const current = await vault.read(taskInboxPath);
  assert.ok(current);
  const [a, , c] = extractTasks(current.text);
  const destination = {
    root: vault.root, path: taskInboxPath, revision: current.revision,
    offset: c.offset, direction: 'before' as const, targetOffset: a.offset,
  };
  const result = await vault.moveInboxTask(destination);
  assert.ok(result.ok);
  const reordered = markdown(last, first, middle);
  assert.equal(await readFile(inbox, 'utf8'), reordered);
  const [moved, , end] = extractTasks(result.note.text);
  assert.equal(moved.project, '乙');
  assert.equal(moved.priority, 'low');
  assert.equal(end.completed, true);

  const restore = { ...destination, revision: result.note.revision, offset: moved.offset,
    direction: 'after' as const, targetOffset: end.offset };
  assert.equal((await vault.moveInboxTask({ ...restore, targetOffset: moved.offset })).ok, true);
  assert.equal((await vault.moveInboxTask({ ...restore, targetOffset: 0 })).ok, false);
  assert.equal(await readFile(inbox, 'utf8'), reordered);
  assert.equal((await vault.moveInboxTask(restore)).ok, true);
  assert.equal(await readFile(inbox, 'utf8'), original);

  const external = original + '\r\n\r\n外部添加的说明';
  await writeFile(inbox, external);
  assert.equal((await vault.moveInboxTask(destination)).ok, false);
  assert.equal(await readFile(inbox, 'utf8'), external);
});

test('清理已完成只移除任务收件箱条目并拒绝旧版本请求', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-task-inbox-clear-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, '普通笔记.md'), '- [x] 保留普通笔记任务\n');
  const vault = await Vault.open(directory);
  const index = new KnowledgeIndex(vault);
  await index.refresh(await vault.list());
  const first = await vault.createInboxTask(vault.root, { text: '已完成收件箱任务', dueDate: null, priority: null, project: null });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  const completedTask = extractTasks(first.note.text)[0];
  const completed = await vault.setTask({ root: vault.root, path: taskInboxPath, revision: first.note.revision, offset: completedTask.offset, completed: true });
  assert.equal(completed.ok, true);
  if (!completed.ok) return;
  const active = await vault.createInboxTask(vault.root, { text: '仍需处理', dueDate: null, priority: null, project: null });
  assert.equal(active.ok, true);
  if (!active.ok) return;

  const outdated = await vault.clearInboxCompleted(vault.root, completed.note.revision);
  assert.deepEqual(outdated, { ok: false, current: active.note, removed: 0 });
  const cleared = await vault.clearInboxCompleted(vault.root, active.note.revision);
  assert.equal(cleared.ok, true);
  assert.equal(cleared.removed, 1);
  assert.ok(cleared.current);
  if (!cleared.current) return;
  assert.deepEqual(extractTasks(cleared.current.text).map(({ text, completed }) => [text, completed]), [['仍需处理', false]]);
  assert.equal(await readFile(path.join(directory, '普通笔记.md'), 'utf8'), '- [x] 保留普通笔记任务\n');
});


test('普通笔记单行任务可直接编辑并保留缩进、列表符号与引用前缀，拒绝过期版本和复杂格式', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-note-task-edit-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, '项目记录.md');
  const original = [
    '# 计划',
    '  * [ ] 核对接口 📅 2026-12-10',
    '> - [x] 已完成项 #项目/Alpha',
    '- [ ] 含[链接](https://example.com)的复杂任务',
    '',
  ].join('\r\n');
  await writeFile(file, original);
  const vault = await Vault.open(directory);
  const note = (await vault.read('项目记录.md'))!;
  const [first, second, third] = extractTasks(note.text);
  assert.equal(first.editable, true);
  assert.equal(second.editable, true);
  assert.equal(third.editable, false);

  const edited = await vault.editTask({
    root: vault.root,
    path: '项目记录.md',
    revision: note.revision,
    offset: first.offset,
    text: '核对接口与权限',
    dueDate: '2026-12-22',
    priority: 'high',
    project: 'Beta',
  });
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  const lines = (await readFile(file, 'utf8')).split('\r\n');
  assert.equal(lines[1], '  * [ ] 核对接口与权限 📅 2026-12-22 ⏫ #项目/Beta');
  assert.equal(lines[2], '> - [x] 已完成项 #项目/Alpha');

  // 过期版本拒绝
  const stale = await vault.editTask({
    root: vault.root,
    path: '项目记录.md',
    revision: note.revision,
    offset: second.offset,
    text: '过期修改',
    dueDate: null,
    priority: null,
    project: null,
  });
  assert.equal(stale.ok, false);

  // 复杂任务拒绝直接单行重写
  const refreshed = extractTasks(edited.note.text);
  await assert.rejects(vault.editTask({
    root: vault.root,
    path: '项目记录.md',
    revision: edited.note.revision,
    offset: refreshed[2].offset,
    text: '尝试覆盖',
    dueDate: null,
    priority: null,
    project: null,
  }), /复杂格式/u);
});

test('批量导入任务必须全量校验，失败不创建收件箱', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-task-import-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const vault = await Vault.open(directory);
  await assert.rejects(vault.importInboxTasks(vault.root, [
    {text:'有效',dueDate:null,priority:null,project:null},
    {text:'',dueDate:null,priority:null,project:null},
    {text:'无效日期',dueDate:'2027-02-29',priority:null,project:null}
  ]),/2、3/);
  assert.equal(await vault.read(taskInboxPath),null);
  const outcome = await vault.importInboxTasks(vault.root, [
    { text: '导入任务一', dueDate: '2026-12-25', priority: 'high', project: 'MyNode', completed: false },
    { text: '导入已完成', dueDate: null, priority: 'low', project: null, completed: true },
  ]);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.added, 2);
  assert.equal(outcome.skipped, 0);
  const saved = (await vault.read(taskInboxPath))!;
  assert.deepEqual(extractTasks(saved.text).map((item) => [item.text, item.completed, item.priority]), [
    ['导入任务一', false, 'high'],
    ['导入已完成', true, 'low'],
  ]);
});
