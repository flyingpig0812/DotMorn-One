import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { promises as fs } from 'node:fs';
import { shortTitle, fitBounds, jump } from '../src/shared/locations.ts';
import { Vault } from './reference/main/vault.ts';
import { History } from './reference/main/history.ts';
import { batchReplace } from './reference/main/replace.ts';
test('同名标签、历史去失效位置、移除副屏和高缩放', () => {
  const files = ['技术/索引/图.md', '备忘/索引/图.md', '图.md'];
  assert.equal(shortTitle(files[0], files), '图 · 技术/索引');
  assert.equal(shortTitle(files[2], files), '/图.md');
  const { place, route } = jump(
    { prior: files.slice(0, 2).map((path) => ({ path, line: 5 })), next: [] },
    { path: files[2], line: 3 },
    'prior',
    (p) => p !== files[1],
  );
  assert.equal(place?.path, files[0]);
  assert.equal(route.next[0].line, 3);
  const display = { x: 0, y: 0, width: 1080, height: 680 },
    left = { ...display, x: -1080 };
  assert.equal(fitBounds(left, [display, left], false).x, -1080);
  assert.deepEqual(fitBounds({ ...left, height: 9900 }, [display], false), display);
});
test('替换严格预检、第二次写入失败后停止、重启恢复和保护后续修改', async (t) => {
  const temp = await fs.mkdtemp(path.join(tmpdir(), 'dt-batch-'));
  t.after(() => fs.rm(temp, { force: true, recursive: true }));
  const dir = path.join(temp, 'vault'),
    profile = path.join(temp, 'profile');
  await fs.mkdir(dir);
  await fs.mkdir(profile);
  const v = await Vault.open(dir),
    h = await new History(v, profile).init();
  const source = '---\ntitle: 测试\n---\n测试\n\n    测试\n\n`测试`';
  for (const name of ['A', 'B', 'C', 'D']) await v.create(name, source);
  await fs.mkdir(path.join(dir, 'Templates'));
  await fs.writeFile(path.join(dir, 'Templates/a.md'), source);
  await fs.mkdir(path.join(dir, 'DotMorn One 任务'));
  const inbox = '<!-- mynode-task-inbox:v1 -->\n- [ ] 测试';
  await fs.writeFile(path.join(dir, 'DotMorn One 任务', '收件箱.md'), inbox);
  const req = { kind: 'preview' as const, query: '测试', value: '验证' };
  const noHits = await batchReplace(v, h, profile, { ...req, query: '无此内容' }, []);
  assert.deepEqual(noHits.rows, []);
  const plan = async () => batchReplace(v, h, profile, req, ['D.md']);
  const before = await plan();
  assert.equal(before.rows.length, 3);
  assert.equal(before.rows[0].count, 1);
  const apply = { ...req, kind: 'apply' as const, selected: before.rows };
  await fs.writeFile(path.join(dir, 'C.md'), '外部修改');
  await assert.rejects(batchReplace(v, h, profile, apply, []));
  assert.equal((await v.read('A.md'))!.text, source);
  await fs.writeFile(path.join(dir, 'C.md'), source);
  const old = v.save.bind(v);
  v.save = async (...args) => {
    if (args[0] === 'B.md') throw Error('模拟失败');
    return old(...args);
  };
  const result = await batchReplace(v, h, profile, apply, []);
  assert.deepEqual(result.done, ['A.md']);
  assert.equal((await v.read('C.md'))!.text, source);
  v.save = old;
  const hist = await new History(v, profile).init();
  assert.deepEqual((await batchReplace(v, hist, profile, { kind: 'last' }, [])).done, ['A.md']);
  await batchReplace(v, hist, profile, { kind: 'undo' }, []);
  assert.equal((await v.read('A.md'))!.text, source);
  await batchReplace(v, hist, profile, apply, []);
  await fs.writeFile(path.join(dir, 'A.md'), '后续修改');
  await assert.rejects(batchReplace(v, hist, profile, { kind: 'undo' }, []));
  assert.equal((await v.read('A.md'))!.text, '后续修改');
  assert.equal(await fs.readFile(path.join(dir, 'DotMorn One 任务', '收件箱.md'), 'utf8'), inbox);
  assert.equal(await fs.readFile(path.join(dir, 'Templates/a.md'), 'utf8'), source);
  assert.equal((await v.read('D.md'))!.text, source);
});
