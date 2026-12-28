import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { Vault } from './reference/main/vault.ts';
import { planTransfer, deliver } from './reference/main/transfer.ts';
import { printDefaults as paper } from '../src/shared/transfer.ts';
import { parseTasks, quickFields } from '../src/shared/task-import.ts';
import { TaskReminders } from './reference/main/task-reminders.ts';

test('导入预检、隐私提示、导出可携带副本，变更后中止', async (t) => {
  const temp = await fs.mkdtemp(path.join(tmpdir(), 'dt-transfer-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const [root, out, incoming] = ['vault', 'out', 'incoming'].map((p) => path.join(temp, p));
  for (const dir of [root, out, incoming]) await fs.mkdir(dir);
  const v = await Vault.open(root);
  const note =
    '---\ntitle: 演示\n---\n# 资料\n[[参考]]\n\n![图](<中文 附件.png>) <!-- mynode-width=300 -->\n\n<script>window.alert(0)</script>\n\npassword: 演示占位\n\n[站点](https://example.invalid)\n\n    代码\n\nC:\\Users\\demo\\file';
  await v.create('介绍', note);
  await v.create('参考', '内容');
  await fs.writeFile(path.join(root, '中文 附件.png'), Buffer.from([1, 2, 3]));
  await fs.writeFile(path.join(root, '表.base'), 'extra: true\n');
  await fs.writeFile(path.join(root, '画.canvas'), '{"nodes":[],"edges":[]}');
  const plan = await planTransfer(v, { paper, scope: '', format: 'markdown' });
  assert.equal(plan.rows.length, 5);
  assert.ok(!JSON.stringify(plan.rows).includes('演示占位'));
  assert.ok(plan.rows.some((r) => r.warnings.some((w) => w.includes('私密'))));
  const items = plan.rows.map((r) => r.path);
  const a = await deliver(plan, items, out);
  assert.equal(a.ok?.length, 5);
  const target = path.join(out, a.name!);
  assert.match(await fs.readFile(path.join(target, '介绍.md'), 'utf8'), /%20/);
  assert.equal(await fs.readFile(path.join(target, '表.base'), 'utf8'), 'extra: true\n');
  const html = (await planTransfer(v, { paper, scope: '介绍.md', format: 'html' })).html!;
  assert.match(html, /data:image\/png/);
  assert.doesNotMatch(html, /<script|C:\\Users|https:\/\/example/i);
  assert.equal((await v.read('介绍.md'))!.text, note);
  await fs.writeFile(path.join(root, '参考.md'), '外部修改');
  await assert.rejects(deliver(plan, items, out), /预览后/);
  await fs.writeFile(path.join(incoming, '介绍.md'), '内容');
  await fs.writeFile(path.join(incoming, '未知.doc'), '未知');
  await fs.writeFile(path.join(incoming, '不支持.exe'), '不可导入');
  await fs.writeFile(path.join(incoming, '损坏.md'), Buffer.from([255, 254, 0]));
  const p = await planTransfer(v, { paper, scope: '', format: 'import' }, incoming);
  assert.ok(p.rows.some(r=>r.path==="未知.doc"&&r.attachment&&!r.skip));
  assert.ok(p.rows.find(r=>r.path==="不支持.exe")?.skip);
  assert.equal(p.rows.filter((r) => r.skip).length, 2);
  assert.equal(p.rows.find((r) => r.path === '介绍.md')!.warnings.length, 1);
  const b = await deliver(p, ['介绍.md'], root);
  assert.equal(b.ok?.length, 1);
  assert.equal((await v.read('介绍.md'))!.text, note);
});
test('任务 CSV 按逻辑记录读取，错误带原始行号，支持去重提示与录入预览', () => {
  const report = parseTasks(
    '内容,截止日期,优先级,项目,已完成\r\n"准备, ""预览""",2027-01-01,高,项目A,true\r\n"换\r\n行",,,,\r\n错误,2027-02-30,其他,,',
  );
  assert.equal(report.count, 3);
  assert.equal(report.entries[0].text, '准备, "预览"');
  assert.equal(report.entries[0].priority, 'high');
  assert.match(report.errors.join(','), /第 3 行.*第 5 行/);
  assert.deepEqual(parseTasks('文字\n文字').duplicates, [2]);
  assert.ok(parseTasks('内容\n'.repeat(501)).errors.length);
  assert.equal(
    quickFields({ text: '发布 2027-01-10 #研发 !高', dueDate: null, project: null, priority: null })!.text,
    '发布',
  );
  assert.equal(quickFields({ text: '发布 1/2', dueDate: null, project: null, priority: null }), null);
});
test('延后跨进程持久，重复唤醒不重复提醒，完成后撤销提醒', async (t) => {
  const temp = await fs.mkdtemp(path.join(tmpdir(), 'dt-remind-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const now = new Date(2026, 10, 1, 12, 0);
  const first = await TaskReminders.open(temp, 'one');
  await first.setSettings({ enabled: true, time: '08:00' });
  const count = () => ({ dueToday: 1, overdue: 0 });
  await first.check(now, count);
  await first.snooze(first.state().summary!.date, now);
  const next = await TaskReminders.open(temp, 'one');
  assert.equal(await next.check(now, count), false);
  const later = new Date(+now + 16 * 60000);
  assert.equal(await next.check(later, count), true);
  assert.equal(await next.check(later, count), false);
  await next.check(later, () => ({ dueToday: 0, overdue: 0 }));
  assert.equal(next.state().summary, null);
});
