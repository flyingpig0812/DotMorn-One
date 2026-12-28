import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Vault } from './reference/main/vault.ts';
import { KnowledgeIndex } from './reference/main/knowledge-index.ts';
import { extractNoteProperties, readNoteProperty, replaceNoteProperty } from './reference/main/note-properties.ts';

test('表格属性读取实际类型，局部替换保留 BOM、CRLF、注释和其他原文', () => {
  const text = '\ufeff' + [
    '---', 'status: active # 保留行内注释', 'count: 12', 'enabled: true', 'title: "标题: #值"',
    'tags: [SQL, "note, one"] # 保留列表注释', 'project:', '  tier: advanced', '---', '', '# 正文', 'status: ignore',
  ].join('\r\n');
  assert.equal(readNoteProperty(text, 'enabled'), true);
  assert.equal(readNoteProperty(text, 'count'), 12);
  assert.deepEqual(readNoteProperty(text, 'tags'), ['SQL', 'note, one']);
  assert.equal(readNoteProperty(text, 'title'), '标题: #值');
  const status = replaceNoteProperty(text, 'status', 'true # used: "中文"');
  assert.equal(status, text.replace('status: active', 'status: "true # used: \\"中文\\""'));
  const changed = replaceNoteProperty(replaceNoteProperty(status, 'count', 0), 'enabled', false);
  assert.equal(changed, status.replace('count: 12', 'count: 0').replace('enabled: true', 'enabled: false'));
  const list = replaceNoteProperty(changed, 'tags', ['下一项', 'sql, 引号']);
  assert.equal(list, changed.replace('[SQL, "note, one"]', '["下一项","sql, 引号"]'));
  assert.throws(() => replaceNoteProperty(list, 'project', '不可替换'), /原笔记/u);
  assert.throws(() => replaceNoteProperty(list, 'count', '字符串不能覆盖数字'), /类型/u);
  assert.deepEqual(extractNoteProperties('测试.md', '测试', text).properties.tags, ['SQL', 'note, one']);
});

test('补填空值、添加已知字段和编辑简单块列表保留其他文本', () => {
  const blank = '---\nstatus: # 保留\n---\n# 正文\n';
  assert.equal(replaceNoteProperty(blank, 'status', 'done'), '---\nstatus: "done" # 保留\n---\n# 正文\n');
  const bare = '\ufeff# 正文\r\n内容\r\n';
  assert.equal(replaceNoteProperty(bare, 'true', false), '\ufeff---\r\n"true": false\r\n---\r\n# 正文\r\n内容\r\n');
  const mapping = '---\n  status: active\n---\n# 正文';
  assert.equal(replaceNoteProperty(mapping, 'due', '2026-12-04'), '---\n  status: active\n  due: "2026-12-04"\n---\n# 正文');
  const items = '---\r\ntags: # 原列表注释\r\n  - a\r\n  - b\r\n# 旁注\r\nstatus: done\r\n---\r\n尾部';
  assert.equal(replaceNoteProperty(items, 'tags', ['甲', '乙']), items.replace('- a\r\n  - b', '- "甲"\r\n  - "乙"'));
  const indentless = '---\ntags:\n- a\n- b\nstatus: done\n---\n说明';
  assert.equal(replaceNoteProperty(indentless, 'tags', []), indentless.replace('- a\n- b', '  []'));
});

test('拒绝格式不安全的属性和疑似未闭合的 YAML 区块', () => {
  const fixtures = [
    '---\nstatus: a\nstatus: b\n---\n说明',
    '---\nstatus: [invalid\n---\n说明',
    '---\nstatus: [&anchor a, *anchor]\n---\n说明',
    '---\nstatus:\n  - a # 项目注释\n---\n说明',
    '---\nstatus: |\n  折叠正文\n---\n说明',
    '---\nstatus: 90071992547409999\n---\n说明',
    '---\nstatus: a\n说明',
  ];
  for (const text of fixtures) assert.throws(() => replaceNoteProperty(text, 'status', 'done'), /原笔记/u, text);
});

test('笔记属性写入拒绝过期版本，读取最新后可保存且重建索引可见', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-property-edit-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const relative = '技术.md';
  const file = path.join(directory, relative);
  const original = '---\nstatus: draft # 留存\n---\n正文\n';
  await writeFile(file, original);
  const vault = await Vault.open(directory);
  const cell = await vault.readNoteProperty(relative, 'status');
  const external = '---\nstatus: reviewed # 留存\n---\n外部修改了正文\n';
  await writeFile(file, external);
  const change = { root: vault.root, path: relative, field: 'status', revision: cell.revision, value: 'done' };
  assert.equal((await vault.setNoteProperty(change)).ok, false);
  assert.equal(await readFile(file, 'utf8'), external);
  const latest = await vault.readNoteProperty(relative, 'status');
  assert.equal(latest.value, 'reviewed');
  assert.equal((await vault.setNoteProperty({ ...change, revision: latest.revision })).ok, true);
  assert.equal(await readFile(file, 'utf8'), external.replace('reviewed', '"done"'));
  const reopened = await Vault.open(directory);
  const index = new KnowledgeIndex(reopened);
  await index.refresh(await reopened.list());
  assert.equal(index.noteProperties()[0].properties.status, 'done');
});

test('批量属性修改逐文件校验修订号，外部变动跳过且不影响其余成功写入', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-property-batch-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, 'A.md'), '---\nstatus: draft\n---\nA\n');
  await writeFile(path.join(directory, 'B.md'), '---\nstatus: draft\n---\nB\n');
  await writeFile(path.join(directory, 'C.md'), '---\nstatus: |\n  多行只读\n---\nC\n');
  const vault = await Vault.open(directory);
  const a = await vault.readNoteProperty('A.md', 'status');
  const b = await vault.readNoteProperty('B.md', 'status');
  const cNote = (await vault.read('C.md'))!;
  // 模拟外部修改 B.md
  await writeFile(path.join(directory, 'B.md'), '---\nstatus: external\n---\nB\n');

  const result = await vault.batchSetNoteProperty({
    root: vault.root,
    field: 'status',
    value: 'done',
    items: [
      { path: 'A.md', revision: a.revision },
      { path: 'B.md', revision: b.revision },
      { path: 'C.md', revision: cNote.revision },
    ],
  });
  assert.deepEqual(result.updated.map((item) => item.path), ['A.md']);
  assert.deepEqual(result.conflicts, ['B.md']);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].path, 'C.md');
  assert.match(await readFile(path.join(directory, 'A.md'), 'utf8'), /status: "done"/u);
  assert.match(await readFile(path.join(directory, 'B.md'), 'utf8'), /status: external/u);
});
