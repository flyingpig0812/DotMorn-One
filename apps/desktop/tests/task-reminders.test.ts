import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { KnowledgeIndex } from './reference/main/knowledge-index.ts';
import { TaskReminders } from './reference/main/task-reminders.ts';
import { Vault } from './reference/main/vault.ts';
import { taskInboxPath } from '../src/shared/contracts.ts';

const due = { dueToday: 1, overdue: 2 };
const at = (day: number, hour: number, minute: number) => new Date(2026, 10, day, hour, minute);

test('按本地时间等待到点和索引就绪，同库当天只提醒一次', async (t) => {
  const profile = await mkdtemp(path.join(tmpdir(), 'MyNode-reminder-clock-'));
  t.after(() => rm(profile, { recursive: true, force: true }));
  const root = path.join(profile, '笔记库');
  const reminders = await TaskReminders.open(profile, root);
  assert.deepEqual(reminders.state(), { root, settings: { enabled: false, time: '09:00' }, summary: null });
  assert.equal(await reminders.check(at(26, 10, 30), () => assert.fail('关闭时不应读取任务')), false);
  await assert.rejects(reminders.setSettings({ enabled: true, time: '24:00' }), /提醒时间/u);
  await assert.rejects(reminders.setSettings({ enabled: true, time: '09:00', systemNotification: 'yes' }), /提醒时间/u);
  await reminders.setSettings({ enabled: true, time: '09:00', systemNotification: true });

  assert.equal(await reminders.check(at(26, 8, 59), () => assert.fail('到点前不应读取任务')), false);
  assert.equal(await reminders.check(at(26, 9, 0), () => null), false);
  assert.equal(await reminders.check(at(26, 9, 0), () => ({ dueToday: 0, overdue: 0 })), false);
  assert.equal(await reminders.check(at(26, 9, 0), (date) => {
    assert.equal(date, '2026-11-26');
    return due;
  }), true);
  assert.deepEqual(reminders.state().summary, { date: '2026-11-26', ...due });
  assert.equal(await reminders.check(at(26, 9, 1), () => due), false);

  reminders.dismiss('2026-11-25');
  assert.ok(reminders.state().summary);
  reminders.dismiss('2026-11-26');
  assert.equal(await reminders.check(at(26, 10, 15), () => due), false);
  const reopened = await TaskReminders.open(profile, root);
  assert.deepEqual(reopened.state().settings, { enabled: true, time: '09:00', systemNotification: true });
  assert.equal(await reopened.check(at(26, 10, 30), () => due), false);
  assert.equal(await reopened.check(at(27, 10, 30), () => due), true);
  assert.deepEqual(reopened.state().summary, { date: '2026-11-27', ...due });

  const other = await TaskReminders.open(profile, path.join(profile, '另一个笔记库'));
  assert.deepEqual(other.state().settings, { enabled: false, time: '09:00' });
  await other.setSettings({ enabled: true, time: '08:00' });
  assert.equal(await other.check(at(26, 11, 0), () => due), true);
  await reopened.setSettings({ enabled: false, time: '09:00' });
  assert.equal(reopened.state().summary, null);
  assert.deepEqual((await TaskReminders.open(profile, root)).state().settings, { enabled: false, time: '09:00' });
  assert.deepEqual(other.state().settings, { enabled: true, time: '08:00' });
});

test('提醒从已保存的收件箱和普通笔记计数，排除完成项、模板和未来任务', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'MyNode-reminder-knowledge-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const inbox = path.join(root, ...taskInboxPath.split('/'));
  await mkdir(path.dirname(inbox));
  await mkdir(path.join(root, 'Templates'));
  await writeFile(inbox, '<!-- mynode-task-inbox:v1 -->\n\n- [ ] 收件箱待办 📅 2026-11-25\n');
  await writeFile(path.join(root, '技术笔记.md'), [
    '- [ ] 今日待办 📅 2026-11-26', '- [ ] 旧待办 📅 2026-11-24', '- [x] 完成 📅 2026-11-25',
    '- [ ] 未来 📅 2026-11-27', '- [ ] 未设置日期', '', '```md', '- [ ] 代码示例 📅 2026-11-25', '```',
  ].join('\n'));
  await writeFile(path.join(root, 'Templates', '任务模板.md'), '- [ ] 模板任务 📅 2026-11-26\n');
  const vault = await Vault.open(root);
  const index = new KnowledgeIndex(vault);
  assert.equal(index.taskDeadlineCounts('2026-11-26'), null);
  await index.refresh(await vault.list());
  assert.deepEqual(index.taskDeadlineCounts('2026-11-26'), due);

  const reminders = await TaskReminders.open(path.join(root, '本机配置'), root);
  await reminders.setSettings({ enabled: true, time: '09:00' });
  const countTasks = (date: string) => index.taskDeadlineCounts(date);
  assert.equal(await reminders.check(at(26, 12, 0), countTasks), true);
  index.remove(taskInboxPath);
  assert.equal(await reminders.check(at(26, 12, 1), countTasks), true);
  assert.deepEqual(reminders.state().summary, { date: '2026-11-26', dueToday: 1, overdue: 1 });
  index.remove('技术笔记.md');
  assert.equal(await reminders.check(at(26, 12, 2), countTasks), true);
  assert.equal(reminders.state().summary, null);
});
