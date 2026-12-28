import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { FileManagement } from './reference/main/file-management.ts';
import { Vault } from './reference/main/vault.ts';

async function fixture(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(tmpdir(), 'MyNode-trash-')));
  t.after(() => rm(temp, { recursive: true, force: true, maxRetries: 4 }));
  const root = path.join(temp, '笔记库');
  const profile = path.join(temp, 'profile');
  await mkdir(root);
  const files = new FileManagement(await Vault.open(root), profile);
  const store = path.join(profile, 'file-trash');
  const recordDir = async (id: string) => path.join(store, (await readdir(store))[0], id);
  return { temp, root, profile, files, store, recordDir };
}

test('相同原路径按回收 ID 分开，彻底删除不触及当前笔记、已恢复副本或其他记录', async t => {
  const { root, files, recordDir } = await fixture(t);
  const file = path.join(root, '同名.md');
  await writeFile(file, '第一版');
  await files.trash('同名.md');
  const [older] = await files.listTrash();
  await writeFile(file, '第二版');
  await files.trash('同名.md');
  const newer = (await files.listTrash()).find(entry => entry.id !== older.id)!;
  assert.ok(newer);
  await writeFile(file, '当前笔记');
  const removed = await recordDir(newer.id);
  await files.purgeTrash(newer);
  await assert.rejects(readdir(removed), { code: 'ENOENT' });
  assert.deepEqual(await files.listTrash(), [older]);
  await assert.rejects(files.purgeTrash(newer), /找不到回收记录/);
  await files.restoreTrash(older.id, '已恢复.md');
  await assert.rejects(files.purgeTrash(older), /找不到回收记录/);
  assert.equal(await readFile(file, 'utf8'), '当前笔记');
  assert.equal(await readFile(path.join(root, '已恢复.md'), 'utf8'), '第一版');
  assert.deepEqual(await files.listTrash(), []);
});

test('只彻底删除这一批文件夹内容，独立回收的子项和后来同名文件夹均可用', async t => {
  const { root, files, recordDir } = await fixture(t);
  const folder = path.join(root, 'Daily');
  await mkdir(path.join(folder, '材料'), { recursive: true });
  await writeFile(path.join(folder, '旧日记.md'), '独立记录');
  await files.trash('Daily/旧日记.md');
  const [child] = await files.listTrash();
  await writeFile(path.join(folder, '材料', '图片.png'), Buffer.from([1, 2, 3]));
  await writeFile(path.join(folder, '视图.base'), 'views: []');
  await files.trash('Daily');
  const parent = (await files.listTrash()).find(item => item.folder)!;
  const directory = await recordDir(parent.id);
  await mkdir(folder);
  await writeFile(path.join(folder, '现在.md'), '保留');
  await files.purgeTrash(parent);
  await assert.rejects(readdir(directory), { code: 'ENOENT' });
  assert.deepEqual(await files.listTrash(), [child]);
  await files.restoreTrash(child.id);
  assert.equal(await readFile(path.join(folder, '旧日记.md'), 'utf8'), '独立记录');
  assert.equal(await readFile(path.join(folder, '现在.md'), 'utf8'), '保留');
});

test('拒绝跨库、路径伪造、已变化的记录与额外文件，核验失败保留原始数据', async t => {
  const { root, temp, profile, files, recordDir } = await fixture(t);
  await writeFile(path.join(root, '图.canvas'), '图数据');
  await files.trash('图.canvas');
  const [item] = await files.listTrash();
  const dir = await recordDir(item.id);
  const other = path.join(temp, '其他库');
  await mkdir(other);
  const otherFiles = new FileManagement(await Vault.open(other), profile);
  await writeFile(path.join(other, '图.canvas'), '其他库');
  await otherFiles.trash('图.canvas');
  const [otherItem] = await otherFiles.listTrash();
  await assert.rejects(otherFiles.purgeTrash(item), /找不到回收记录/);
  await assert.rejects(files.purgeTrash(otherItem), /找不到回收记录/);
  await assert.rejects(files.purgeTrash({ ...item, id: '../' + item.id }), /无效/);
  await assert.rejects(files.purgeTrash({ ...item, id: '-'.repeat(36) }), /无效/);
  await assert.rejects(files.purgeTrash({ ...item, path: '../图.canvas' }), /已变化/);
  await assert.rejects(files.purgeTrash({ ...item, folder: true }), /已变化/);
  await assert.rejects(files.purgeTrash({ ...item, deletedAt: 'stale' }), /已变化/);
  await writeFile(path.join(dir, '额外文件'), '保留');
  await assert.rejects(files.purgeTrash(item), /非预期文件/);
  assert.equal(await readFile(path.join(dir, '额外文件'), 'utf8'), '保留');
  assert.equal(await readFile(path.join(dir, 'payload'), 'utf8'), '图数据');
  assert.deepEqual(await files.listTrash(), [item]);
  assert.deepEqual(await otherFiles.listTrash(), [otherItem]);
});

test('先扫描子目录再删除，遇到目录联接时整个回收记录保持不变', async t => {
  const { root, files, recordDir } = await fixture(t);
  await mkdir(path.join(root, '文件夹'));
  await writeFile(path.join(root, '文件夹', 'A.md'), '回收文件');
  await files.trash('文件夹');
  const [item] = await files.listTrash();
  const payload = path.join(await recordDir(item.id), 'payload');
  await writeFile(path.join(root, '目标.md'), '库内文件');
  await symlink(root, path.join(payload, 'Z'), 'junction');
  await assert.rejects(files.purgeTrash(item), /目录联接/);
  assert.equal(await readFile(path.join(payload, 'A.md'), 'utf8'), '回收文件');
  assert.equal(await readFile(path.join(root, '目标.md'), 'utf8'), '库内文件');
  assert.deepEqual(await files.listTrash(), [item]);
});

test('回收站根目录重定向到其他目录时拒绝彻底删除', async t => {
  const { root, files, store, temp, recordDir } = await fixture(t);
  await writeFile(path.join(root, '记录.md'), '保留内容');
  await files.trash('记录.md');
  const [item] = await files.listTrash();
  const directory = await recordDir(item.id);
  const redirected = path.join(temp, '重定向目录');
  await rename(store, redirected);
  await symlink(redirected, store, 'junction');
  await assert.rejects(files.purgeTrash(item), /位置异常/);
  assert.equal(await readFile(path.join(directory, 'payload'), 'utf8'), '保留内容');
});
