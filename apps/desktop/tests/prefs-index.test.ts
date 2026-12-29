import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { cleanLayout, preferenceFile, conflict, initialLayout, currentTheme } from '../src/shared/preferences.ts';
import { KnowledgeIndex } from './reference/main/knowledge-index.ts';
import { Vault } from './reference/main/vault.ts';

test('宽度默认全宽，读取和导入已有偏好时保留三种有效选项', () => {
  assert.equal(initialLayout.width, '全宽');
  assert.equal(cleanLayout({}).width, '全宽');
  const imported = (width: unknown) => preferenceFile({ version: 1, theme: 'light', keys: {}, layout: { width } }).layout.width;
  assert.equal(imported('非法值'), '全宽');
  for (const width of ['固定', '舒适', '全宽'] as const) {
    assert.equal(cleanLayout({ width }).width, width);
    assert.equal(imported(width), width);
  }
});

test('浅紫偏好导入导出、跟随系统与无效主题', () => {
  const config = { version: 1, theme: 'lavender', keys: {}, layout: {} };
  const exported = JSON.stringify(preferenceFile(config));
  assert.equal(preferenceFile(JSON.parse(exported)).theme, 'lavender');
  assert.equal(currentTheme(false, 'lavender', false), 'lavender');
  assert.equal(currentTheme(true, 'lavender', true), 'light');
  assert.equal(currentTheme(true, 'lavender', false), 'dark');
  for (const theme of ['system', 'toString', null, 'unknown'])
    assert.throws(() => preferenceFile({ ...config, theme }));
});

test('偏好严格清单、版本和按键范围', () => {
  const example = {
    version: 1,
    theme: 'dark',
    keys: {},
    layout: { ...initialLayout, rail: ['任务清单', '白板'], omit: ['加粗', '无效项'], root: '本机路径' },
    query: '私人搜索',
  };
  const normalized = preferenceFile(example);
  assert.deepEqual(normalized.layout.rail, ['canvas']);
  assert.deepEqual(normalized.layout.omit, ['bold']);
  assert.deepEqual(cleanLayout({rail: ['今天的日记','daily','canvas','toString']}).rail, ['daily','canvas']);
  assert.deepEqual(cleanLayout({tools:['italic','加粗']}).tools.slice(0,2), ['italic','bold']);
  assert.doesNotMatch(JSON.stringify(normalized), /本机路径|私人搜索|无效项/);
  assert.throws(() => preferenceFile({ ...example, version: 2 }));
  assert.throws(() => preferenceFile({ ...example, keys: { find: 'Ctrl+P' } }), /冲突/);
  assert.ok(conflict('find', 'Alt+F4', {}));
  assert.equal(conflict('task', 'Ctrl+N', { n: 'Ctrl+N' }), '');
  assert.equal(currentTheme(true, 'dark', true), 'light');
  assert.equal(currentTheme(false, 'dark', true), 'dark');
});
test('今日笔记兼容旧版隐藏偏好和导入文件，保留其他导航项并去重', () => {
  const old = { rail: ['今天的日记', '白板'] };
  assert.deepEqual(cleanLayout(old).rail, ['daily', 'canvas']);
  assert.deepEqual(old.rail, ['今天的日记', '白板']);
  const layout = { rail: [...old.rail, '今日笔记', '未知'] };
  const normalized = preferenceFile({ version: 1, theme: 'light', keys: {}, layout });
  assert.deepEqual(normalized.layout.rail, ['daily', 'canvas']);
  assert.deepEqual(cleanLayout(initialLayout).rail, []);
});
test('短时写入、改名、删除、白板改动后索引等于新建索引', async (t) => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'dt-index-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const v = await Vault.open(dir),
    index = new KnowledgeIndex(v);
  const edit = async (n: number, round: number) =>
    fs.writeFile(
      path.join(dir, '样本' + n + '.md'),
      '[[目标]] #轮次' + round + '\n- [ ] 待办 ' + round + '-' + n,
    );
  await v.create('目标', '查询目标');
  const canvas = path.join(dir, '图.canvas');
  await fs.writeFile(canvas, '{"nodes":[],"edges":[]}');
  await index.refresh(await v.list());
  const check = async () => {
    const other = new KnowledgeIndex(v);
    const files = await v.list();
    await index.refreshChangedFiles(files);
    await other.refresh(files);
    for (const choose of [
      (x: KnowledgeIndex) => x.state().tags,
      (x: KnowledgeIndex) => x.tasks(),
      (x: KnowledgeIndex) => x.backlinks('目标.md'),
      (x: KnowledgeIndex) => x.graph(),
      (x: KnowledgeIndex) => x.search('待办', ''),
    ])
      assert.deepEqual(choose(index), choose(other));
    other.close();
  };
  await Promise.all(Array.from({ length: 60 }, (_, i) => edit(i, 1)));
  await check();
  const first = index.refresh(await v.list());
  await Promise.all(Array.from({ length: 50 }, (_, i) => edit(i, 2)));
  await first;
  await fs.rename(path.join(dir, '样本50.md'), path.join(dir, '新名字.md'));
  await fs.unlink(path.join(dir, '样本52.md'));
  await fs.writeFile(canvas, '{"nodes":[],"edges":[],"extra":true}');
  await check();
  assert.equal(index.tasks().length, 59);
  index.close();
});
