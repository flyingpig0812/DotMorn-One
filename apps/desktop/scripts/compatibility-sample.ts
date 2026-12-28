// 新建独立样例，核对 MyNode 局部改写的结果。Obsidian 双向核对须另行执行。
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vault } from '../tests/reference/main/vault.ts';
import { changeBaseView } from '../tests/reference/main/base-editor.ts';
import { evaluateBase } from '../tests/reference/main/bases.ts';
import { parseCanvas } from '../src/shared/workbench.ts';
import { extractTasks } from '../src/shared/markdown-knowledge.ts';

const output = fileURLToPath(new URL('../release/verification-0.36.0/', import.meta.url));
await mkdir(output, { recursive: true });
const sample = await mkdtemp(path.join(output, 'compatibility-'));
const originals = path.join(sample, 'before');
const checked = path.join(sample, 'after');
await mkdir(originals);

const note = '索引 复查.md', view = '开发视图.base', board = '流程.canvas';
const crlf = (lines: string[]) => '\uFEFF' + lines.join('\r\n') + '\r\n';
const text = crlf([
  '---', 'status: open # 保留这一行注释', '负责人 姓名: 测试', 'extra: [a, b]', '---',
  '# 索引复查', '', '![配图](pic.png)<!-- mynode-width=176 --> ![原图](pic.png)', '',
  '| 项目 | 说明 |', '| --- | --- |', '| 中文 | 甲\\|乙 |', '',
  '- [ ] 开发计划', '  - [x] 结构校验', '  - [ ] 回读', '',
]);
const config = crlf([
  '# 共享视图，验证局部保存', 'views:', '  - type: table', '    name: 原视图',
  '    order:', '      - file.name', '      - status', '    customKeep: 42',
  '  - type: cards', '    name: 看图', '    order:', '      - file.name',
]);
const canvas = {
  nodes: [{ id: 'file1', type: 'file', file: note, x: 0, y: 0, width: 350, height: 250, extra: '保留' }],
  edges: [], customKeep: { category: '计划' }
};
// 沿用 features-smoke 中用于校验附件字节的测试像素。
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfZsAAAAASUVORK5CYII=', 'base64');
for (const [name, value] of Object.entries({ [note]: text, [view]: config, [board]: JSON.stringify(canvas), 'pic.png': pixel })) {
  await writeFile(path.join(originals, name), value, { flag: 'wx' });
}
await cp(originals, checked, { recursive: true, force: false, errorOnExist: true });
const vault = await Vault.open(checked);
const taskList = extractTasks(text);
assert.equal(taskList.length, 3);
assert.equal(taskList.filter(t => t.parent === taskList[0].offset).length, 2);
const current = (await vault.read(note))!;
assert.ok((await vault.setNoteProperty({ root: vault.root, path: note, revision: current.revision, field: 'status', value: 'done' })).ok);
assert.equal((await vault.read(note))!.text, text.replace('status: open', 'status: "done"'));
const initial = (await vault.readBaseSnapshot(view))!;
const change = changeBaseView(initial.text, 0, { name: '复查视图' });
assert.ok((await vault.saveBase(view, change.updated, initial.revision)).ok);
const updated = await vault.readBase(view);
assert.equal(updated, config.replace('原视图', '"复查视图"'));
evaluateBase(updated, [], 0);
evaluateBase(updated, [], 1);
const page = (await vault.read(board))!;
const next = parseCanvas(page.text);
next.nodes[0].x = 80;
assert.ok((await vault.save(board, JSON.stringify(next), page.revision)).ok);
canvas.nodes[0].x = 80;
assert.deepEqual(parseCanvas((await vault.read(board))!.text), canvas);
assert.deepEqual(await readFile(path.join(checked, 'pic.png')), pixel);
const report = {
  app: 'DotMorn One 0.36.0', changes: ['status open → done', '原视图 → 复查视图', 'file1.x 0 → 80'],
  unchanged: ['image', 'CRLF', 'BOM', 'comments', 'table', 'children', 'extra fields'],
  obsidian: '待实机双向核对'
};
await writeFile(path.join(sample, 'checks.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
console.log(sample);
