import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { evaluateBase } from './reference/main/bases.ts';
import { changeBaseView, describeBaseEditor, manageBaseView } from './reference/main/base-editor.ts';
import { extractNoteProperties } from './reference/main/note-properties.ts';
import { Vault } from './reference/main/vault.ts';
import type { BaseViewPatch } from '../src/shared/bases.ts';

function note(file: string, yaml = '', extra?: { tags?: string[]; links?: string[] }) {
  return {
    ...extractNoteProperties(file, path.posix.basename(file, '.md'), yaml ? '---\n' + yaml + '\n---\n' : ''),
    ...(extra ?? {}),
  };
}

const source = `filters:
  and:
    - 'file.ext == "md"'
    - 'file.inFolder("技术")'
    - not:
        - 'status == "归档"'
        - 'disabled == true'
properties:
  分数: {displayName: 优先级}
  file.basename: {displayName: 名称}
views:
  - name: 重点事项
    type: table
    order: [note.分数, file.basename, file.path, file.folder]
    filters:
      or:
        - 'note.分数 >= 2.5'
        - 'note["需要跟进"] == true'
    sort:
      - {property: note.分数, direction: DESC}
      - {property: file.basename, direction: ASC}
    limit: 2
  - name: 按目录
    type: table
    order: [file.name]
    filters: 'note.分数 < 2.5'
  - {type: cards, name: 卡片, order: [file.basename, note.分数], image: note.cover}
  - {type: gallery, name: 未知布局}
`;

test('合并全局和视图筛选，按真实属性类型比较，支持表格与卡片视图及按名查询', () => {
  const notes = [
    note('技术/低优先级.md', '分数: 1.25'),
    note('技术/排除的归档.md', '分数: 501\nstatus: 归档'),
    note('技术/排除的禁用.md', '分数: 500\ndisabled: true'),
    note('技术手册/同名前缀.md', '分数: 999'),
    note('技术/子目录/B.md', '分数: 7.25\ncover: Assets/b.png'),
    note('技术/A.md', '分数: 7.25'),
    note('技术/C.md', '分数: 1.75\n需要跟进: true'),
  ];
  const first = evaluateBase(source, notes, 0);
  assert.equal(first.error, null);
  assert.equal(first.viewType, 'table');
  assert.deepEqual(first.views.map(({ name }) => name), ['重点事项', '按目录', '卡片', '未知布局']);
  assert.deepEqual(first.columns.map((column) => column.label), ['优先级', '名称', 'file.path', 'file.folder']);
  assert.deepEqual(first.rows.map((row) => row.cells), [
    [7.25, 'A', '技术/A.md', '技术'],
    [7.25, 'B', '技术/子目录/B.md', '技术/子目录'],
  ]);
  const second = evaluateBase(source, notes, '按目录');
  assert.equal(second.error, null);
  assert.deepEqual(second.rows.map((row) => row.cells[0]), ['低优先级.md', 'C.md']);
  const cards = evaluateBase(source, notes, 2);
  assert.equal(cards.error, null);
  assert.equal(cards.viewType, 'cards');
  assert.equal(cards.imageField, 'note.cover');
  assert.equal(cards.rows.find((row) => row.path === '技术/子目录/B.md')?.image, 'Assets/b.png');
  const unknown = evaluateBase(source, notes, 3);
  assert.match(unknown.error ?? '', /表格和卡片/u);
  assert.deepEqual(unknown.rows, []);
});

test('遇到不支持的筛选、排序、无分组的 groupOrder 或无效 YAML 时不返回部分结果', () => {
  const notes = [note('技术/A.md', 'status: 已完成\nproject: {name: 开发}'), note('技术/B.md', 'status: 待处理')];
  const header = 'views:\n  - type: table\n';
  const invalid = [
    header + '    filters: \'file.unknownFn("未归档")\'\n',
    header + '    filters:\n      or:\n        - \'file.ext == "md"\'\n        - \'formula.score > 1\'\n',
    header + '    filters: \'project != "开发"\'\n',
    header + '    sort: [{property: formula.score, direction: ASC}]\n',
    header + '    groupOrder: []\n',
    header + '    filters:\n      and: []\n      not: []\n',
    header + '    limit: -1\n',
    'views: [',
    'views: &view [*view]',
  ];
  for (const config of invalid) {
    const result = evaluateBase(config, notes, 0);
    assert.ok(result.error, config);
    assert.deepEqual(result.rows, [], config);
  }
  const result = evaluateBase(header + '    order: [formula.score, note.status]\n', notes, 0);
  assert.equal(result.error, null);
  assert.match(result.warnings[0], /formula\.score/u);
  assert.deepEqual(result.rows[0].cells, [null, '已完成']);
  const limitZero = evaluateBase(header + '    limit: 0\n', notes, 0);
  assert.equal(limitZero.error, null);
  assert.deepEqual(limitZero.rows, []);
});

test('支持单字段分组、未设置组、groupOrder 排序隐藏、limit 截断及组内与表尾汇总', () => {
  const notes = [
    note('A.md', 'status: 待整理\nscore: 10'),
    note('B.md', 'status: 待整理\nscore: 20'),
    note('C.md', 'status: 已整理\nscore: 5'),
    note('D.md', 'score: 30'),
    note('E.md', 'status: 忽略\nscore: 99'),
  ];
  const groupedSource = `views:
  - name: 分组汇总
    type: table
    order: [file.basename, note.status, note.score]
    groupBy: {property: note.status, direction: ASC}
    groupOrder:
      - 已整理
      - {key: 忽略, hidden: true}
    sort:
      - {property: note.score, direction: DESC}
    summaries:
      note.score: sum
      note.status: count
    limit: 3
`;
  const result = evaluateBase(groupedSource, notes, 0);
  assert.equal(result.error, null);
  assert.equal(result.groups?.length, 2);
  assert.equal(result.groups?.[0].label, '已整理');
  assert.equal(result.groups?.[0].count, 1);
  assert.equal(result.groups?.[0].summaries?.[2], '求和 5');
  assert.equal(result.groups?.[1].label, '待整理');
  assert.equal(result.groups?.[1].count, 2);
  assert.deepEqual(result.groups?.[1].rows.map((r) => r.path), ['B.md', 'A.md']);
  assert.equal(result.groups?.[1].summaries?.[2], '求和 30');
  assert.equal(result.rows.length, 3);
  assert.equal(result.summaries?.[2], '求和 35');
  assert.equal(result.summaries?.[1], '计数 3');

  // 不设 limit 时，未设置组排在非空组之后
  const all = evaluateBase(groupedSource.replace('    limit: 3\n', ''), notes, 0);
  assert.equal(all.error, null);
  assert.deepEqual(all.groups?.map((g) => [g.label, g.count, !!g.empty]), [
    ['已整理', 1, false],
    ['待整理', 2, false],
    ['未设置', 1, true],
  ]);

  // 列表属性分组明确拒绝
  const listGroup = evaluateBase('views:\n  - type: table\n    groupBy: note.tags\n', [note('X.md', 'tags: [a, b]')], 0);
  assert.match(listGroup.error ?? '', /列表属性分组/u);
});

test('支持公式列求值、错误单元格隔离，以及标签、链接、列表包含和日期高级筛选', () => {
  const notes = [
    note('A.md', 'score: 4\ndue: "2026-12-10"\ntags: [sql, backend]', { tags: ['项目/A'], links: ['目标文档'] }),
    note('B.md', 'score: 0\ndue: "2026-12-20"\ntags: [frontend]', { tags: ['笔记'], links: ['其他'] }),
  ];
  const advancedSource = `formulas:
  weighted: note.score * 10
  ratio: 100 / note.score
views:
  - name: 公式表
    type: table
    order: [file.basename, formula.weighted, formula.ratio]
    sort: [{property: formula.weighted, direction: DESC}]
  - name: 高级筛选
    type: table
    order: [file.basename]
    filters:
      and:
        - 'file.hasTag("项目")'
        - 'file.hasLink("目标文档")'
        - 'note.tags.contains("sql")'
        - 'note.due <= "2026-12-15"'
`;
  const first = evaluateBase(advancedSource, notes, 0);
  assert.equal(first.error, null);
  assert.equal(first.columns[1].formula, true);
  assert.equal(first.rows[0].cells[1], 40);
  assert.equal(first.rows[0].cells[2], 25);
  assert.equal(first.rows[1].cells[2], null);
  assert.match(first.rows[1].cellErrors?.[2] ?? '', /除数不能为 0/u);

  const second = evaluateBase(advancedSource, notes, 1);
  assert.equal(second.error, null);
  assert.deepEqual(second.rows.map((row) => row.path), ['A.md']);
});

test('数据库可新建和读取，拒绝覆盖、穿越目录和通过正文保存接口修改', async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'mynode-bases-test-'));
  try {
    await mkdir(path.join(temp, '技术'));
    const vault = await Vault.open(temp);
    const created = await vault.createBase('项目.base', '技术');
    assert.equal(created.path, '技术/项目.base');
    const entries = await vault.list();
    assert.equal(entries[0].children?.[0].name, '项目');
    const original = await vault.readBase(created.path);
    const preview = evaluateBase(original, [note('测试.md')], 0);
    assert.equal(preview.error, null);
    assert.equal(preview.rows[0].cells[0], '测试.md');
    await assert.rejects(vault.createBase('项目', '技术'), { code: 'EEXIST' });
    await assert.rejects(vault.createBase('项目', '..'));
    await assert.rejects(vault.save(created.path, 'overwrite', 'invalid'));
    assert.equal(await readFile(path.join(temp, created.path), 'utf8'), original);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

const editableSource = '\uFEFF' + [
  '# 文件注释', 'filters: \'file.ext == "md"\'', 'formulas:', '  points: note.score * 10 # 公式注释',
  'properties:', '  status: { displayName: 状态, custom: keep } # 属性注释',
  'views:', '  - type: table', '    name: 旧名称 # 视图注释', '    order:', '      - file.name', '    limit: 3 # 上限注释',
  '  - {type: table, name: 保留视图, order: [note.status], filters: {and: [{or: [\'note.a == 1\', \'note.b == 2\']}]}}',
  '# 末尾注释', '',
].join('\r\n');

test('局部配置保留 BOM、CRLF、注释、公式和复杂视图，支持分组、汇总和移除别名', () => {
  const notes = [
    note('技术/A.md', 'score: 2\nstatus: 待整理'),
    note('技术/B.md', 'score: 4\nstatus: 待整理'),
    note('技术/C.md', 'score: 10\nstatus: 已整理'),
    note('其他/D.md', 'score: 9\nstatus: 待整理'),
  ];
  const start = describeBaseEditor(editableSource, 'revision', 0, notes);
  assert.deepEqual(start.locked, { formulas: '该字段含有注释、锚点或特殊 YAML 写法，请在原文件中编辑。' });
  assert.equal(start.revision, 'revision');
  assert.equal(start.globalFilter, true);
  const status = start.options.find((entry) => entry.property === 'note.status');
  assert.deepEqual(status?.usedBy, ['保留视图']);

  const patch = {
    name: '技术笔记清单',
    order: ['note.status', 'file.basename', 'note.score'],
    filters: { mode: 'and', conditions: [{ folder: '技术' }, { property: 'note.status', operator: '==', value: '待整理' }] },
    sort: [{ property: 'note.score', direction: 'DESC' }],
    groupBy: { property: 'note.status', direction: 'ASC' },
    summaries: { 'note.score': 'sum' },
    limit: 1,
    aliases: [{ property: 'note.status', label: '整理状态' }, { property: 'note.score', label: '优先级' }],
  } satisfies BaseViewPatch;
  const result = changeBaseView(editableSource, 0, patch);
  assert.ok(result.updated.startsWith('\uFEFF# 文件注释\r\n'));
  assert.doesNotMatch(result.updated, /(?<!\r)\n/u);
  for (const marker of ['  points: note.score * 10 # 公式注释', ' # 视图注释', '# 上限注释', ', custom: keep } # 属性注释',
    '  - {type: table, name: 保留视图', '# 末尾注释']) {
    assert.ok(result.updated.includes(marker), marker);
  }
  const output = evaluateBase(result.updated, notes, result.selected);
  assert.equal(output.error, null);
  assert.deepEqual(output.columns.map((column) => column.label), ['整理状态', 'file.basename', '优先级']);
  assert.deepEqual(output.rows.map((row) => row.path), ['技术/B.md']);
  assert.equal(output.groups?.[0].count, 1);
  assert.equal(output.summaries?.[2], '求和 4');
  const reopened = describeBaseEditor(result.updated, 'next', 0, notes);
  assert.deepEqual(reopened.fields.groupBy, patch.groupBy);
  assert.deepEqual(reopened.fields.summaries, patch.summaries);

  // 清空 limit、清空 groupBy、移除共享别名（同时保留 custom: keep）
  const cleared = changeBaseView(result.updated, 0, {
    limit: null,
    groupBy: null,
    summaries: {},
    aliases: [{ property: 'note.status', label: null }],
  });
  const afterClear = describeBaseEditor(cleared.updated, '', 0, notes);
  assert.equal(afterClear.fields.limit, null);
  assert.equal(afterClear.fields.groupBy, null);
  assert.deepEqual(afterClear.fields.summaries, {});
  assert.equal(afterClear.options.find((o) => o.property === 'note.status')?.alias, '');
  assert.match(cleared.updated, /custom: keep/u);
  assert.match(cleared.updated, /# 上限注释/u);
});

test('视图管理支持复制、移动顺序和删除，并拒绝删除最后一个视图', () => {
  const clean = `views:
  - type: table
    name: 视图一
    order: [file.name]
  - type: cards
    name: 视图二
    order: [file.basename]
`;
  const duplicated = manageBaseView(clean, { kind: 'duplicate', view: 0 });
  assert.equal(duplicated.selected, 2);
  assert.deepEqual(evaluateBase(duplicated.updated, [], 0).views.map((v) => v.name), ['视图一', '视图二', '视图一 副本']);

  const moved = manageBaseView(duplicated.updated, { kind: 'move', view: 2, direction: 'up' });
  assert.equal(moved.selected, 1);
  assert.deepEqual(evaluateBase(moved.updated, [], 0).views.map((v) => v.name), ['视图一', '视图一 副本', '视图二']);

  const deleted = manageBaseView(moved.updated, { kind: 'delete', view: 1 });
  assert.deepEqual(evaluateBase(deleted.updated, [], 0).views.map((v) => v.name), ['视图一', '视图二']);

  const oneLeft = manageBaseView(deleted.updated, { kind: 'delete', view: 1 });
  assert.throws(() => manageBaseView(oneLeft.updated, { kind: 'delete', view: 0 }), /至少需要保留一个视图/u);
});

test('新增和重命名视图保留原有配置，按字段保护复杂筛选与行内注释', () => {
  const originalView = '  - {type: table, name: 保留视图, order: [note.status], filters: {and: [{or: [\'note.a == 1\', \'note.b == 2\']}]}}';
  const description = describeBaseEditor(editableSource, '', 1, []);
  assert.ok(description.locked.filters);
  assert.throws(() => changeBaseView(editableSource, 1, { filters: { mode: 'and', conditions: [] } }), /筛选/u);
  const renamed = changeBaseView(editableSource, 1, { name: '复杂筛选' });
  assert.equal(renamed.updated, editableSource.replace(originalView, originalView.replace('name: 保留视图', 'name: "复杂筛选"')));
  const added = changeBaseView(editableSource, null, { name: '新表格', order: ['file.basename'] });
  assert.equal(added.selected, 2);
  assert.ok(added.updated.includes(originalView));
  assert.match(added.updated, /name: "新表格"/u);
  assert.throws(() => changeBaseView(added.updated, null, { name: '新表格' }), /同名/u);
  assert.equal(changeBaseView(added.updated, 2, {}).updated, added.updated);

  const withComments = 'views:\n  - type: table\n    order:\n      - file.name # 列注释\n';
  assert.ok(describeBaseEditor(withComments, '', 0, []).locked.order);
  assert.throws(() => changeBaseView(withComments, 0, { order: ['file.path'] }), /注释/u);
  assert.match(changeBaseView(withComments, 0, { name: '允许改名' }).updated, /file.name # 列注释/u);
});

test('保存配置依赖文件修订号，外部更新保持原样且 Markdown 正文不被修改', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'mynode-base-edit-test-'));
  try {
    const vault = await Vault.open(directory);
    const { path: config } = await vault.createBase('配置');
    const { path: markdown } = await vault.create('来源', '# 正文');
    const file = path.join(directory, config);
    const previous = (await vault.readBaseSnapshot(config))!;
    const updated = changeBaseView(previous.text, 0, { name: '新名称', limit: 3 });
    assert.equal((await vault.saveBase(config, updated.updated, previous.revision)).ok, true);
    const saved = (await vault.readBaseSnapshot(config))!;
    const external = saved.text + '# 外部修改\n';
    await writeFile(file, external);
    assert.equal((await vault.saveBase(config, previous.text, saved.revision)).ok, false);
    assert.equal(await readFile(file, 'utf8'), external);
    assert.equal((await vault.read(markdown))?.text, '# 正文');
    await assert.rejects(vault.saveBase(markdown, updated.updated, previous.revision), /\.base/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('列别名映射到原始 Markdown 字段，分别标记计算列和不可安全修改的单元格', () => {
  const source = `properties:
  note.负责人 姓名: {displayName: 负责人}
views:
  - type: table
    order: [file.name, 'note["负责人 姓名"]', status, note.items, note.details, formula.score]
`;
  const result = evaluateBase(source, [
    note('普通笔记.md', 'status: 待整理\nitems: [SQL]\ndetails: {source: 笔记}'),
    note('行内映射.md', '{ status: 草稿 }'),
    note('空白笔记.md'),
    note('带注释列表.md', 'items:\n  - SQL # 保留注释'),
    extractNoteProperties('格式异常.md', '格式异常', '---\nstatus: 草稿\n'),
  ], 0);
  assert.equal(result.error, null);
  assert.deepEqual(result.columns.map(({ field }) => field), [null, '负责人 姓名', 'status', 'items', 'details', null]);
  assert.equal(result.columns[1].label, '负责人');
  assert.equal(result.rows[0].cells[1], null);
  assert.deepEqual(result.rows[0].readOnlyCells, [4]);
  assert.equal(result.rows[1].cells[2], '草稿');
  assert.deepEqual(result.rows[1].readOnlyCells, [1, 2, 3, 4]);
  assert.equal(result.rows[2].readOnlyCells, undefined);
  assert.deepEqual(result.rows[3].cells[3], ['SQL']);
  assert.deepEqual(result.rows[3].readOnlyCells, [3]);
  assert.deepEqual(result.rows[4].readOnlyCells, [1, 2, 3, 4]);
});
