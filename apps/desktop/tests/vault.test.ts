import { mkdtemp, readFile, writeFile, mkdir, chmod, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vault } from './reference/main/vault.ts';

test('笔记库保护已有内容并识别外部修改', async (t) => {
  const temp = await mkdtemp(path.join(tmpdir(), 'MyNode-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, '中文 笔记库');
  await mkdir(root);
  const vault = await Vault.open(root);
  const { path: notePath, note } = await vault.create('排查记录');
  const file = path.join(root, notePath);

  await assert.rejects(vault.create('排查记录', '不覆盖'), { code: 'EEXIST' });
  assert.deepEqual(await vault.list(), [{ name: '排查记录', path: '排查记录.md' }]);
  const saved = await vault.save(notePath, '# 初稿\r\n', note.revision);
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(await readFile(file, 'utf8'), '# 初稿\r\n');

  await writeFile(file, '# 磁盘版本');
  const conflict = await vault.save(notePath, '# 编辑器版本', saved.note.revision);
  assert.equal(conflict.ok, false);
  if (conflict.ok || !conflict.current) throw new Error('缺少磁盘版本');
  assert.equal(conflict.current.text, '# 磁盘版本');
  assert.equal(await readFile(file, 'utf8'), '# 磁盘版本');

  await chmod(file, 0o444);
  try {
    await assert.rejects(vault.save(notePath, '写入失败', conflict.current.revision));
    assert.equal(await readFile(file, 'utf8'), '# 磁盘版本');
  } finally {
    await chmod(file, 0o666);
  }
});

test('禁止读取库外路径和目录联接', async (t) => {
  const temp = await mkdtemp(path.join(tmpdir(), 'MyNode-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'vault');
  const outside = path.join(temp, 'outside');
  await mkdir(root);
  await mkdir(outside);
  await writeFile(path.join(outside, 'sample.md'), '# 外部');
  await symlink(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  const vault = await Vault.open(root);
  assert.deepEqual(await vault.list(), []);
  await assert.rejects(vault.read('../outside/sample.md'));
  await assert.rejects(vault.read('linked/sample.md'));
  await assert.rejects(vault.create('CON'));
});
