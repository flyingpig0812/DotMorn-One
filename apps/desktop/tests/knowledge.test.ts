import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Vault } from './reference/main/vault.ts';
import { KnowledgeIndex } from './reference/main/knowledge-index.ts';
import { fixBrokenLinks, scanBrokenLinks } from './reference/main/references.ts';
import { extractKnowledge } from '../src/shared/markdown-knowledge.ts';
import { expandTemplate, searchFolderPrefix, searchText, wikiResolver } from '../src/shared/knowledge.ts';

test('目录前缀兼容 Windows 分隔符、全角英文字母和末尾斜杠，排除同名前缀的兄弟目录', () => {
  for (const input of ['A/二级', ' A/二级/ ', 'a\\二级', 'Ａ\\二级\\']) {
    const prefix = searchFolderPrefix(input);
    for (const ext of ['md', 'base', 'canvas', 'csv']) {
      assert.ok(searchText('A/二级/子/测试.' + ext).startsWith(prefix));
      assert.ok(!searchText('A/二级旧/测试.' + ext).startsWith(prefix));
    }
  }
  assert.equal(searchFolderPrefix(' / '), '');
});

test('链接和标签忽略代码、标准链接文本和转义符号', () => {
  const markdown = [
    '# 标题', '', '#资料  #Dev   #dev', '',
    '正文 [[目录/名字|别名 #不算]]，[[普通笔记]]。',
    '第二行 [[跨段链接]]。',
    '行内代码 \u0060#代码 [[假链接]]\u0060',
    '\\[[转义链接]] 和 \\#转义',
    '[#链接标签](https://example.test/)',
    '',
    '~~~', '#围栏 [[围栏链接]]', '~~~',
  ].join('\n');
  assert.deepEqual(extractKnowledge(markdown), {
    tags: ['资料', 'Dev'],
    tasks: [],
    links: [
      { target: '目录/名字', line: 5 },
      { target: '普通笔记', line: 5 },
      { target: '跨段链接', line: 6 },
    ],
  });
});

test('同名链接必须消歧，显式路径同时支持根目录笔记', () => {
  const resolve = wikiResolver([
    { title: '缓存设计', path: '缓存设计.md' },
    { title: '缓存设计', path: '参考/缓存设计.md' },
  ]);
  assert.equal(resolve('缓存设计').length, 2);
  assert.equal(resolve('./缓存设计')[0]?.path, '缓存设计.md');
  assert.equal(resolve('参考/缓存设计')[0]?.path, '参考/缓存设计.md');
  assert.deepEqual(resolve('其他/缓存设计'), []);
});

test('增量索引反映文件保存、外部编辑和删除', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-index-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'Templates'));
  await mkdir(path.join(directory, '参考'));
  await writeFile(path.join(directory, '缓存设计.md'), '# 缓存设计');
  await writeFile(path.join(directory, '参考', '缓存设计.md'), '旧版说明');
  await writeFile(path.join(directory, 'Templates', '排查.md'), '# {{title}}\n{{date}}\n模板正文');
  await writeFile(path.join(directory, '排查记录.md'), '# 排查\n\n检查 CacheHandler #排查 [[缓存设计]]');
  await writeFile(path.join(directory, '损坏.md'), Buffer.from([0xff]));
  const vault = await Vault.open(directory);
  const index = new KnowledgeIndex(vault);
  await index.refresh(await vault.list());
  assert.equal(index.state().skipped, 1);
  assert.equal(index.search('缓', '')[0]?.title, '缓存设计');
  assert.equal(index.search('cachehandler', '排查')[0]?.title, '排查记录');
  assert.equal(index.search('模板正文', '').length, 0);
  assert.equal(index.backlinks('缓存设计.md').length, 0);

  const before = await vault.read('排查记录.md');
  const saved = await vault.save('排查记录.md', '排查 [[./缓存设计]] #技术', before!.revision);
  if (!saved.ok) throw new Error('无法保存测试笔记');
  index.record('排查记录.md', saved.note);
  assert.deepEqual(index.state().tags, [{ tag: '技术', count: 1 }]);
  assert.deepEqual(index.backlinks('缓存设计.md'), [{ title: '排查记录', path: '排查记录.md', line: 1 }]);

  await writeFile(path.join(directory, '排查记录.md'), '变更复测 [[参考/缓存设计]]');
  await index.refresh(await vault.list());
  assert.equal(index.search('变更', '')[0]?.title, '排查记录');
  assert.equal(index.backlinks('缓存设计.md').length, 0);
  assert.equal(index.backlinks('参考/缓存设计.md').length, 1);
  await rm(path.join(directory, '参考', '缓存设计.md'));
  await index.refresh(await vault.list());
  assert.equal(index.backlinks('参考/缓存设计.md').length, 0);

  const created = await vault.createFromTemplate('示例.md', 'Templates/排查.md');
  assert.match(created.note.text, /^# 示例\n\d{4}-\d{2}-\d{2}\n模板正文$/);
  assert.equal(expandTemplate('{{title}} {{date}} {{other}}', '标题', new Date(2026, 0, 3)), '标题 2026-01-03 {{other}}');
  await assert.rejects(vault.createFromTemplate('不创建', '排查记录.md'));
});

test('初次索引并行读取有限数量文件且保持路径顺序', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-index-parallel-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const paths = Array.from({ length: 24 }, (_, index) => `笔记-${String(index).padStart(2, '0')}.md`);
  await Promise.all(paths.map((file) => writeFile(path.join(directory, file), `# ${file}\n\n并发扫描 #性能`)));
  const vault = await Vault.open(directory);
  const originalRead = vault.indexFile.bind(vault);
  const reads: string[] = [];
  let active = 0;
  let maxActive = 0;
  vault.indexFile = async (file, previous) => {
    reads.push(file);
    active++;
    maxActive = Math.max(maxActive, active);
    try {
      await new Promise((resolve) => setTimeout(resolve, 2));
      return await originalRead(file, previous);
    } finally {
      active--;
    }
  };
  const index = new KnowledgeIndex(vault);
  await index.refresh(await vault.list());
  assert.deepEqual(reads.sort(), [...paths].sort());
  assert.ok(maxActive > 1);
  assert.ok(maxActive <= 8);
  assert.equal(index.state().indexing, false);
  assert.deepEqual(index.search('', '').map(({ path }) => path), paths.sort((a, b) => a.localeCompare(b, 'zh-CN')));
});

test('断链扫描可检出外部重命名导致的 Wiki、相对链接与白板断链，并按指纹安全批量修复', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'MyNode-broken-links-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, '归档'));
  await mkdir(path.join(directory, 'Assets'));
  await writeFile(path.join(directory, '归档', '设计方案.md'), '# 设计方案\n');
  await writeFile(path.join(directory, 'Assets', '结构图.png'), 'png');
  await writeFile(path.join(directory, '总览.md'), [
    '参考 [[设计方案-旧]] 以及 [[设计方案]]',
    '图片 ![图](结构图.png)',
  ].join('\n'));
  await writeFile(path.join(directory, '看板.canvas'), JSON.stringify({
    nodes: [{ id: 'n1', type: 'file', file: '旧目录/设计方案.md', x: 0, y: 0, width: 200, height: 100 }],
    edges: [],
  }));

  const vault = await Vault.open(directory);
  const scan = await scanBrokenLinks(vault);
  assert.equal(scan.items.length, 3);
  const relItem = scan.items.find((item) => item.kind === 'relative');
  const canvasItem = scan.items.find((item) => item.kind === 'canvas');
  const wikiItem = scan.items.find((item) => item.kind === 'wiki');
  assert.ok(relItem?.candidates.includes('Assets/结构图.png'));
  assert.ok(canvasItem?.candidates.includes('归档/设计方案.md'));
  assert.ok(wikiItem);

  const fixed = await fixBrokenLinks(vault, scan.fingerprint, [
    { id: wikiItem.id, target: '归档/设计方案.md' },
    { id: relItem!.id, target: 'Assets/结构图.png' },
    { id: canvasItem!.id, target: '归档/设计方案.md' },
  ]);
  assert.equal(fixed.ok, true);
  assert.equal(fixed.fixed, 3);
  assert.equal(fixed.affected.length, 2);

  const afterScan = await scanBrokenLinks(vault);
  assert.equal(afterScan.items.length, 0);

  // 过期指纹拒绝再次写入
  const stale = await fixBrokenLinks(vault, scan.fingerprint, [{ id: wikiItem.id, target: '归档/设计方案.md' }]);
  assert.equal(stale.ok, false);
  assert.equal(stale.fixed, 0);
});
