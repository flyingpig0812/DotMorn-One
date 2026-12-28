import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { KnowledgeIndex } from './reference/main/knowledge-index.ts';
import { Vault } from './reference/main/vault.ts';
import { taskInboxPath } from '../src/shared/contracts.ts';
import { extractTasks } from '../src/shared/markdown-knowledge.ts';
import { nextTaskDate, taskRecurrenceSuffix } from '../src/shared/task-recurrence.ts';

test('按原排期计算每天、每周、每月的下次日期，跳过已错过的周期', () => {
  const daily = { frequency: 'daily', anchorDay: 30, generated: false } as const;
  const weekly = { frequency: 'weekly', anchorDay: 30, generated: false } as const;
  const monthly = { frequency: 'monthly', anchorDay: 31, generated: false } as const;
  assert.equal(nextTaskDate('2026-11-30', '2026-12-04', daily), '2026-12-05');
  assert.equal(nextTaskDate('2026-11-30', '2026-12-09', weekly), '2026-12-14');
  assert.equal(nextTaskDate('2026-12-07', '2026-12-04', weekly), '2026-12-14');
  assert.equal(nextTaskDate('2027-01-31', '2027-01-31', monthly), '2027-02-28');
  assert.equal(nextTaskDate('2028-01-31', '2028-01-31', monthly), '2028-02-29');
  assert.equal(nextTaskDate('2028-02-29', '2028-02-29', monthly), '2028-03-31');
  assert.equal(nextTaskDate('2028-04-30', '2028-07-31', monthly), '2028-08-31');
  assert.equal(nextTaskDate('9999-12-31', '9999-12-31', daily), null);
});

test('收件箱重复任务完成后生成下次并保留格式、月底锚点与防重复记录', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-recurring-inbox-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let vault = await Vault.open(directory);
  const inbox = path.join(directory, ...taskInboxPath.split('/'));
  const due = '2028-01-31';
  const january = new Date(2028, 0, 31, 12);
  const february = new Date(2028, 1, 29, 12);
  const draft = { text: '**月度复盘**', dueDate: due, priority: 'high', project: '复盘/开发', repeat: 'monthly' } as const;
  await assert.rejects(vault.createInboxTask(vault.root, { ...draft, dueDate: null }), /填写截止日期/u);
  const created = await vault.createInboxTask(vault.root, draft);
  assert.ok(created.ok);
  const initial = created.note.text.trimEnd().replace(/\n/gu, '\r\n');
  await writeFile(inbox, initial);

  async function currentTask(date: string) {
    const note = await vault.read(taskInboxPath);
    assert.ok(note);
    const task = extractTasks(note.text).find((item) => item.dueDate === date);
    assert.ok(task);
    return { task, change: { root: vault.root, path: taskInboxPath, offset: task.offset, revision: note.revision } };
  }

  const first = await currentTask(due);
  assert.deepEqual(first.task.recurrence, { frequency: 'monthly', anchorDay: 31, generated: false });
  const completed = await vault.setTask({ ...first.change, completed: true }, january);
  assert.ok(completed.ok);
  const savedText = await readFile(inbox, 'utf8');
  const marker = { frequency: 'monthly', anchorDay: 31, generated: false } as const;
  const body = '**月度复盘** ⏫ #项目/复盘/开发';
  assert.ok(savedText.endsWith(
    '- [x] ' + body + taskRecurrenceSuffix(due, { ...marker, generated: true }) + '\r\n' +
    '- [ ] ' + body + taskRecurrenceSuffix('2028-02-29', marker),
  ));
  assert.equal((await vault.setTask({ ...first.change, completed: true }, january)).ok, false);

  vault = await Vault.open(directory);
  const index = new KnowledgeIndex(vault);
  await index.refresh(await vault.list());
  assert.deepEqual(index.taskDeadlineCounts('2028-02-29'), { dueToday: 1, overdue: 0 });
  const old = await currentTask(due);
  assert.ok(old.task.recurrence?.generated);
  assert.ok((await vault.setTask({ ...old.change, completed: false }, january)).ok);
  const restored = await currentTask(due);
  assert.ok((await vault.setTask({ ...restored.change, completed: true }, january)).ok);
  assert.equal(await readFile(inbox, 'utf8'), savedText);

  const next = await currentTask('2028-02-29');
  const edited = await vault.editInboxTask({ ...next.change, ...draft, dueDate: '2028-02-29', text: '更新复盘清单' });
  assert.ok(edited.ok);
  const dueInFebruary = await currentTask('2028-02-29');
  assert.equal(dueInFebruary.task.recurrence?.anchorDay, 31);
  assert.ok((await vault.setTask({ ...dueInFebruary.change, completed: true }, february)).ok);
  const dueInMarch = await currentTask('2028-03-31');
  assert.equal(dueInMarch.task.text, '更新复盘清单');
  assert.equal(dueInMarch.task.completed, false);
});

test('普通笔记即使含有重复标记，勾选时也只改复选框', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-recurring-note-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = '笔记.md';
  const text = '- [ ] 普通待办' + taskRecurrenceSuffix('2028-01-31', { frequency: 'daily', anchorDay: 31, generated: false });
  await writeFile(path.join(directory, file), text);
  const vault = await Vault.open(directory);
  const note = await vault.read(file);
  assert.ok(note);
  const [task] = extractTasks(note.text);
  assert.ok((await vault.setTask({
    root: vault.root, path: file, offset: task.offset, revision: note.revision, completed: true,
  }, new Date(2028, 0, 31, 9))).ok);
  assert.equal(await readFile(path.join(directory, file), 'utf8'), text.replace('- [ ]', '- [x]'));
});
