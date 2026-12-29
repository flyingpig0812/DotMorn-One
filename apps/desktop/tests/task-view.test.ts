import test from 'node:test';
import assert from 'node:assert/strict';
import { taskInboxPath, type TaskItem } from '../src/shared/contracts.ts';
import { calendarDate, canOrderInbox, filterTasks, inboxView, taskSection, taskView, type TaskView } from '../src/shared/task-view.ts';

test('任务月历跨年、短月和闰年保留首选日期，无日期时定位目标月第一天', () => {
  assert.equal(calendarDate('2026-12', 1, 10), '2027-01-10');
  assert.equal(calendarDate('2027-01', -1, 10), '2026-12-10');
  assert.equal(calendarDate('2027-01', 1, 31), '2027-02-28');
  assert.equal(calendarDate('2027-02', 1, 31), '2027-03-31');
  assert.equal(calendarDate('2028-03', -1, 31), '2028-02-29');
  assert.equal(calendarDate('2026-06', 1, 0), '2026-07-01');
});

const today = '2026-06-01';
function record(path: string, data: Partial<TaskItem>): TaskItem {
  return { path, title: path, revision: '1', offset: 0, line: 1, text: '核对 SQL', inbox: path === taskInboxPath,
    completed: false, priority: null, project: '研发', dueDate: today, recurrence: null, ...data };
}
const inbox = record(taskInboxPath, { priority: 'high' });
const note = record('笔记/上线.md', {});
const late = record('文档.md', { dueDate: '2026-05-31', project: '文档' });
const done = record(taskInboxPath, { completed: true, offset: 30, dueDate: '2026-05-31' });
const list = [inbox, note, late, done];
const select = (patch: Partial<TaskView>) => filterTasks(list, taskView(patch), today);

test('收件箱与普通笔记分开，空收件箱不回退到全库', () => {
  assert.deepEqual(select(inboxView()), [inbox, done]);
  assert.deepEqual(select({ source: 'notes' }), [note, late]);
  assert.deepEqual(filterTasks([note], inboxView(), today), []);
  assert.deepEqual(select({ source: '原笔记已移动.md' }), []);
  assert.deepEqual(select({}), list);
});

test('项目和期限跨来源汇总，状态、关键词和优先级可叠加', () => {
  assert.deepEqual(select({ filter: '今天到期' }), [inbox, note]);
  assert.deepEqual(select({ filter: '已逾期' }), [late]);
  assert.deepEqual(select({ filter: '已完成' }), [done]);
  assert.deepEqual(select({ project: '研发' }), [inbox, note, done]);
  assert.deepEqual(select({ project: '研发', query: 'sql', priority: 'unset', filter: '未完成' }), [note]);
  assert.deepEqual(select({ source: 'notes', query: '上线' }), [note]);
  assert.equal(taskSection(taskView({ project: '研发' })), '项目');
  assert.equal(taskSection(inboxView()), '收件箱');
});

test('仅在没有附加筛选的完整收件箱提供顺序调整', () => {
  assert.equal(canOrderInbox(inboxView()), true);
  for (const patch of [{ project: '研发' }, { query: 'SQL' }, { filter: '未完成' }, { source: 'notes' }, { priority: 'high' }] as const) {
    assert.equal(canOrderInbox({ ...inboxView(), ...patch }), false);
  }
});
