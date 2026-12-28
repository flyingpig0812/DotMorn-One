import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GitService } from './reference/main/git-service.ts';
import { loadSession, saveSession } from './reference/main/workspace-session.ts';
import { Vault } from './reference/main/vault.ts';
import { parseCanvas } from '../src/shared/workbench.ts';

test('日记按本地日期复用，白板保存可重开并保留卡片和连线', async (test) => {
  const root = await mkdtemp(path.join(tmpdir(), 'MyNode-content-'));
  test.after(() => rm(root, { recursive: true, force: true }));
  const vault = await Vault.open(root);
  await mkdir(path.join(root, 'Templates'));
  await writeFile(path.join(root, 'Templates', '模板.md'), '# {{title}}\n{{date}}\n记录');
  const first = await vault.today('Templates/模板.md');
  assert.match(first.path, /^Daily\/\d{4}-\d{2}-\d{2}\.md$/);
  assert.match(first.note.text, /^# \d{4}-\d{2}-\d{2}\n\d{4}-\d{2}-\d{2}\n记录$/);
  const second = await vault.today();
  assert.deepEqual(second, first);

  const board = await vault.createCanvas('项目笔记');
  const shape = JSON.stringify({
    metadata: { application: 'round-trip-fixture' },
    nodes: [
      { id: 'a', type: 'text', text: '先梳理', x: 20, y: 30, width: 100, height: 80, color: '2', custom: { keep: true } },
      { id: 'b', type: 'file', file: first.path, subpath: '#记录', x: 145, y: 30, width: 100, height: 80 },
      { id: 'c', type: 'link', url: 'https://example.invalid/reference', x: 270, y: 30, width: 100, height: 80 },
      { id: 'd', type: 'group', label: '背景分组', background: 'Assets/board.png', backgroundStyle: 'ratio', x: 20, y: 140, width: 240, height: 160 },
      { id: 'e', type: 'future-widget', x: 390, y: 30, width: 100, height: 80, vendorData: ['preserve', 3] },
    ],
    edges: [
      { id: 'e1', fromNode: 'a', toNode: 'b', fromSide: 'right', toSide: 'left', fromEnd: 'arrow', toEnd: 'none', color: '#336699', label: '引用', vendorEdge: 1 },
      { id: 'e2', fromNode: 'c', toNode: 'd', label: '未识别字段保留', customEdge: { keep: true } },
    ],
  });
  const saved = await vault.save(board.path, shape, board.note.revision);
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  const reopened = await Vault.open(root);
  assert.deepEqual(parseCanvas((await reopened.read(board.path))!.text), JSON.parse(shape));
  assert.deepEqual(parseCanvas('{"metadata":{"preserved":true}}'), {
    metadata: { preserved: true }, nodes: [], edges: [],
  });
  assert.throws(() => parseCanvas(JSON.stringify({ nodes: [{ id: 'bad', type: 'text', text: '', x: 0, y: 0, width: 100, height: 80, color: '#12' }], edges: [] })));
  assert.throws(() => parseCanvas(JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: '', x: 0, y: 0, width: 100, height: 80 }], edges: [{ id: 'bad', fromNode: 'a', toNode: 'a', toEnd: 'circle' }] })));
  await assert.rejects(vault.save(board.path, '{"nodes":[],"edges":[{"id":"e","fromNode":"a","toNode":"b"}]}', saved.note.revision));
  assert.equal(await readFile(path.join(root, board.path), 'utf8'), shape);
});

const run = promisify(execFile);

async function git(root: string, ...args: string[]) {
  return (await run('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true })).stdout;
}

async function identity(root: string) {
  await git(root, 'config', 'user.name', 'MyNode Test');
  await git(root, 'config', 'user.email', 'mynode@example.invalid');
  await git(root, 'config', 'core.autocrlf', 'false');
  await git(root, 'config', 'commit.gpgSign', 'false');
}

test('Git 源码管理使用独立仓库，提交、同步和合并冲突可复核', async (test) => {
  const root = await mkdtemp(path.join(tmpdir(), 'MyNode-git-'));
  test.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const remote = path.join(root, '远端.git');
  const first = path.join(root, '电脑 A');
  const second = path.join(root, '电脑 B');
  await mkdir(first);
  await git(root, 'init', '--bare', '--initial-branch=main', remote);
  const vault = await Vault.open(first);
  const service = new GitService(vault.root);
  assert.equal((await service.state()).repository, false);
  await service.act('initialize');
  await git(first, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  await identity(first);
  await git(first, 'remote', 'add', 'origin', remote);

  const file = '中文 笔记.md';
  await writeFile(path.join(first, file), '首版\n');
  assert.equal((await service.state()).changes[0].path, file);
  assert.equal((await service.act('stage', file)).changes[0].staged, 'A');
  assert.match(await service.diff(file), /首版/);
  assert.equal((await service.act('unstage', file)).changes[0].worktree, '?');
  await service.act('stage', file);
  await service.act('commit', '首版');
  assert.equal((await service.act('push')).upstream, 'origin/main');
  await git(root, 'clone', remote, second);
  await identity(second);

  await writeFile(path.join(second, '远端.md'), '新增远端笔记\n');
  await git(second, 'add', '--', '远端.md');
  await git(second, 'commit', '-m', '远端新增笔记');
  await git(second, 'push');
  assert.equal((await service.act('sync')).behind, 0);
  assert.equal(await readFile(path.join(first, '远端.md'), 'utf8'), '新增远端笔记\n');

  await writeFile(path.join(first, file), '本机修改\n');
  await assert.rejects(service.act('sync'), /先提交/);
  await service.act('stage', file);
  await service.act('commit', '本机修改');
  await writeFile(path.join(second, file), '另一台电脑修改\n');
  await git(second, 'add', '--', file);
  await git(second, 'commit', '-m', '另一台电脑修改');
  await git(second, 'push');

  await assert.rejects(service.act('sync'));
  assert.deepEqual((await service.state()).conflicts, [file]);
  const body = await readFile(path.join(first, file), 'utf8');
  assert.match(body, /本机修改/);
  assert.match(body, /另一台电脑修改/);
  await assert.rejects(service.act('push'), /先解决冲突/);
  await writeFile(path.join(first, file), '手动合并结果\n');
  await service.act('stage', file);
  await service.act('commit', '处理冲突');
  assert.equal((await service.act('push')).ahead, 0);

  await mkdir(path.join(first, '目录'));
  const child = await Vault.open(path.join(first, '目录'));
  assert.equal((await new GitService(child.root).state()).repository, false);
  await assert.rejects(new GitService(child.root).act('initialize'), /位于其他仓库/);
});

test('Git 冲突面板读取三方版本，校验过期内容并只暂存当前文件', async (test) => {
  const root = await mkdtemp(path.join(tmpdir(), 'MyNode-git-conflicts-'));
  test.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const vault = await Vault.open(root);
  const service = new GitService(vault.root);
  const first = '冲突一.md';
  const second = '冲突二.md';
  await git(root, 'init', '-q', '--initial-branch=main');
  await identity(root);
  await writeFile(path.join(root, first), '# 共同基准一\n');
  await writeFile(path.join(root, second), '# 共同基准二\n');
  await git(root, 'add', '--', first, second);
  await git(root, 'commit', '-m', '共同基准');

  await git(root, 'checkout', '-qb', 'incoming');
  await writeFile(path.join(root, first), '# 传入版本一\n');
  await writeFile(path.join(root, second), '# 传入版本二\n');
  await git(root, 'add', '--', first, second);
  await git(root, 'commit', '-m', '传入修改');

  await git(root, 'checkout', 'main');
  await writeFile(path.join(root, first), '# 本机版本一\n');
  await writeFile(path.join(root, second), '# 本机版本二\n');
  await git(root, 'add', '--', first, second);
  await git(root, 'commit', '-m', '本机修改');
  await assert.rejects(git(root, 'merge', 'incoming'));
  const before = await service.state();
  assert.equal(before.conflicts.length, 2);
  assert.ok(before.conflicts.includes(first));
  assert.ok(before.conflicts.includes(second));

  const comparison = await service.conflict(first);
  assert.equal(comparison.base, '# 共同基准一\n');
  assert.equal(comparison.ours, '# 本机版本一\n');
  assert.equal(comparison.theirs, '# 传入版本一\n');
  const current = await vault.read(first);
  assert.ok(current);
  await writeFile(path.join(root, first), '# 在对比期间发生的外部修改\n');
  await assert.rejects(service.resolveConflict(first, comparison.fingerprint, first, { [first]: current.revision },
    async (file) => (await vault.read(file))?.revision ?? null), /被修改/);
  assert.equal((await service.state()).conflicts.length, 2);

  const refreshed = await service.conflict(first);
  const disk = await vault.read(first);
  assert.ok(disk);
  const saved = await vault.save(first, '# 已确认的合并结果\n', disk.revision);
  assert.ok(saved.ok);
  if (!saved.ok) return;
  await service.resolveConflict(first, refreshed.fingerprint, first, { [first]: saved.note.revision },
    async (file) => (await vault.read(file))?.revision ?? null);
  const afterFirst = await service.state();
  assert.deepEqual(afterFirst.conflicts, [second]);
  const firstIndex = (await git(root, 'ls-files', '--stage', '-z', '--', first)).split('\0').filter(Boolean);
  const secondIndex = (await git(root, 'ls-files', '--stage', '-z', '--', second)).split('\0').filter(Boolean);
  assert.equal(firstIndex.length, 1);
  assert.match(firstIndex[0], / 0\t/u);
  assert.equal(secondIndex.length, 3);
  assert.ok(secondIndex.every((entry) => / [123]\t/u.test(entry)));
  assert.equal(await readFile(path.join(root, first), 'utf8'), '# 已确认的合并结果\n');

  const secondComparison = await service.conflict(second);
  const secondDisk = await vault.read(second);
  assert.ok(secondDisk);
  const secondSaved = await vault.save(second, secondComparison.ours + '\n' + secondComparison.theirs, secondDisk.revision);
  assert.ok(secondSaved.ok);
  if (!secondSaved.ok) return;
  await service.resolveConflict(second, secondComparison.fingerprint, second, { [second]: secondSaved.note.revision },
    async (file) => (await vault.read(file))?.revision ?? null);
  assert.deepEqual((await service.state()).conflicts, []);
  await service.act('commit', '解决两个独立冲突');
});

test('Git 重命名冲突按路径组对比和解决，并保留组外暂存文件', async (test) => {
  const root = await mkdtemp(path.join(tmpdir(), 'MyNode-git-rename-conflict-'));
  test.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const vault = await Vault.open(root);
  const service = new GitService(vault.root);
  const base = '旧 名.md';
  const oursPath = '本机 名.md';
  const theirsPath = '传入 名.md';
  await git(root, 'init', '-q', '--initial-branch=main');
  await identity(root);
  await writeFile(path.join(root, base), '# 标题\n共同段落\n');
  await git(root, 'add', '--', base);
  await git(root, 'commit', '-m', '共同版本');

  await git(root, 'checkout', '-qb', 'incoming');
  await git(root, 'mv', '--', base, theirsPath);
  await writeFile(path.join(root, theirsPath), '# 标题\n共同段落\n传入修改\n');
  await git(root, 'add', '--', theirsPath);
  await git(root, 'commit', '-m', '传入重命名');
  await git(root, 'checkout', 'main');
  await git(root, 'mv', '--', base, oursPath);
  await writeFile(path.join(root, oursPath), '# 标题\n共同段落\n本机修改\n');
  await git(root, 'add', '--', oursPath);
  await git(root, 'commit', '-m', '本机重命名');
  await assert.rejects(git(root, 'merge', 'incoming'));

  const state = await service.state();
  assert.equal(state.conflictGroups.length, 1);
  const group = state.conflictGroups[0];
  assert.equal(group.kind, 'rename-rename');
  assert.equal(group.resolvable, true);
  assert.ok(group.paths.includes(base));
  assert.ok(group.paths.includes(oursPath));
  assert.ok(group.paths.includes(theirsPath));
  const comparison = await service.conflict(group.path);
  assert.equal(comparison.basePath, base);
  assert.equal(comparison.oursPath, oursPath);
  assert.equal(comparison.theirsPath, theirsPath);
  assert.match(comparison.ours ?? '', /本机修改/u);
  assert.match(comparison.theirs ?? '', /传入修改/u);

  const originalRevisions = Object.fromEntries(await Promise.all(group.paths.map(async (file) =>
    [file, (await vault.read(file))?.revision ?? null] as const)));
  await writeFile(path.join(root, oursPath), '# 外部改动\n');
  await assert.rejects(service.resolveConflict(group.path, comparison.fingerprint, theirsPath, originalRevisions,
    async (file) => (await vault.read(file))?.revision ?? null), /被修改/u);
  assert.equal((await service.state()).conflictGroups.length, 1);

  const currentRevisions = Object.fromEntries(await Promise.all(group.paths.map(async (file) =>
    [file, (await vault.read(file))?.revision ?? null] as const)));
  const target = await vault.read(theirsPath);
  assert.ok(target);
  const saved = await vault.save(theirsPath, '# 手工合并\n', target.revision);
  assert.ok(saved.ok);
  if (!saved.ok) return;
  await writeFile(path.join(root, '组外暂存.md'), '# 不应被改动\n');
  await git(root, 'add', '--', '组外暂存.md');
  await service.resolveConflict(group.path, comparison.fingerprint, theirsPath,
    { ...currentRevisions, [theirsPath]: saved.note.revision },
    async (file) => (await vault.read(file))?.revision ?? null);

  assert.deepEqual((await service.state()).conflicts, []);
  assert.equal((await vault.read(theirsPath))?.text, '# 手工合并\n');
  assert.equal(await vault.read(base), null);
  assert.equal(await vault.read(oursPath), null);
  assert.match(await git(root, 'ls-files', '--stage', '-z', '--', theirsPath), / 0\t/u);
  assert.match(await git(root, 'ls-files', '--stage', '-z', '--', '组外暂存.md'), / 0\t/u);
  assert.equal((await git(root, 'ls-files', '-u')).trim(), '');
});

test('Git 重命名删除和重命名修改冲突按共同旧路径归组', async (test) => {
  const tempRoot = await mkdtemp(path.join(tmpdir(), 'MyNode-git-rename-kinds-'));
  test.after(() => rm(tempRoot, { recursive: true, force: true, maxRetries: 3 }));

  async function makeConflict(name: string, incoming: 'delete' | 'modify') {
    const root = path.join(tempRoot, name);
    await mkdir(root);
    const base = '旧稿.md';
    const oursPath = '本机稿.md';
    const baseText = '# 标题\n共同内容\n保留段落一\n保留段落二\n保留段落三\n';
    await git(root, 'init', '-q', '--initial-branch=main');
    await identity(root);
    await writeFile(path.join(root, base), baseText);
    await git(root, 'add', '--', base);
    await git(root, 'commit', '-m', '共同版本');

    await git(root, 'checkout', '-qb', 'incoming');
    if (incoming === 'delete') {
      await rm(path.join(root, base));
      await git(root, 'add', '-u', '--', base);
    } else {
      await writeFile(path.join(root, base), baseText.replace('共同内容', '传入修改'));
      await git(root, 'add', '--', base);
    }
    await git(root, 'commit', '-m', incoming === 'delete' ? '传入删除' : '传入修改');

    await git(root, 'checkout', 'main');
    await git(root, 'mv', '--', base, oursPath);
    await writeFile(path.join(root, oursPath), incoming === 'delete' ? baseText + '本机保留\n' : baseText.replace('共同内容', '本机修改'));
    await git(root, 'add', '--', oursPath);
    await git(root, 'commit', '-m', '本机重命名并修改');
    await assert.rejects(git(root, 'merge', 'incoming'));
    const vault = await Vault.open(root);
    const service = new GitService(vault.root);
    const state = await service.state();
    assert.equal(state.conflictGroups.length, 1);
    return { root, base, oursPath, vault, service, group: state.conflictGroups[0] };
  }

  const renameDelete = await makeConflict('重命名删除', 'delete');
  assert.equal(renameDelete.group.kind, 'rename-delete');
  assert.equal(renameDelete.group.oursPath, renameDelete.oursPath);
  assert.equal(renameDelete.group.theirsPath, null);
  assert.ok(renameDelete.group.paths.includes(renameDelete.base));
  const deleted = await renameDelete.service.conflict(renameDelete.group.path);
  assert.equal(deleted.theirs, null);
  const deleteRevisions = Object.fromEntries(await Promise.all(deleted.paths.map(async (file) =>
    [file, (await renameDelete.vault.read(file))?.revision ?? null] as const)));
  await renameDelete.service.resolveConflict(deleted.path, deleted.fingerprint, renameDelete.oursPath, deleteRevisions,
    async (file) => (await renameDelete.vault.read(file))?.revision ?? null);
  assert.deepEqual((await renameDelete.service.state()).conflicts, []);

  const renameModify = await makeConflict('重命名修改', 'modify');
  assert.equal(renameModify.group.kind, 'rename-modify');
  assert.equal(renameModify.group.basePath, renameModify.base);
  assert.equal(renameModify.group.oursPath, renameModify.oursPath);
  assert.equal(renameModify.group.theirsPath, renameModify.base);
  const modified = await renameModify.service.conflict(renameModify.group.path);
  assert.match(modified.ours ?? '', /本机修改/u);
  assert.match(modified.theirs ?? '', /传入修改/u);
});

test('Git 修改删除冲突允许保留删除或恢复文件，新增新增冲突提供无基准对比', async (test) => {
  const tempRoot = await mkdtemp(path.join(tmpdir(), 'MyNode-git-delete-conflict-'));
  test.after(() => rm(tempRoot, { recursive: true, force: true, maxRetries: 3 }));

  async function makeConflict(name: string, base: string | null, ours: string | null, theirs: string | null) {
    const root = path.join(tempRoot, name);
    await mkdir(root);
    const file = name + '.md';
    const absolute = path.join(root, file);
    await git(root, 'init', '-q', '--initial-branch=main');
    await identity(root);
    if (base !== null) await writeFile(absolute, base);
    else await writeFile(path.join(root, '基准.md'), '# 基准\n');
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', '共同基准');

    async function setVersion(value: string | null) {
      if (value === null) {
        await rm(absolute, { force: true });
        await git(root, 'add', '-u', '--', file);
      } else {
        await writeFile(absolute, value);
        await git(root, 'add', '--', file);
      }
    }

    await git(root, 'checkout', '-qb', 'incoming');
    await setVersion(theirs);
    await git(root, 'commit', '-m', '传入修改');
    await git(root, 'checkout', 'main');
    await setVersion(ours);
    await git(root, 'commit', '-m', '本机修改');
    await assert.rejects(git(root, 'merge', 'incoming'));
    const vault = await Vault.open(root);
    const service = new GitService(vault.root);
    assert.ok((await service.state()).conflicts.includes(file));
    return { root, file, absolute, vault, service };
  }

  const keepDelete = await makeConflict('本机修改传入删除', '# 共同内容\n', '# 本机保留\n', null);
  const deletedVersion = await keepDelete.service.conflict(keepDelete.file);
  assert.equal(deletedVersion.base, '# 共同内容\n');
  assert.equal(deletedVersion.ours, '# 本机保留\n');
  assert.equal(deletedVersion.theirs, null);
  const current = await keepDelete.vault.read(keepDelete.file);
  await keepDelete.service.resolveConflict(keepDelete.file, deletedVersion.fingerprint, null,
    { [keepDelete.file]: current?.revision ?? null }, async (file) => (await keepDelete.vault.read(file))?.revision ?? null);
  assert.equal(await keepDelete.vault.read(keepDelete.file), null);
  assert.deepEqual((await keepDelete.service.state()).conflicts, []);
  assert.equal((await git(keepDelete.root, 'ls-files', '-u', '--', keepDelete.file)).trim(), '');

  const restoreOurs = await makeConflict('本机删除传入修改', '# 共同内容\n', null, '# 传入保留\n');
  const restoreVersion = await restoreOurs.service.conflict(restoreOurs.file);
  assert.equal(restoreVersion.ours, null);
  assert.equal(restoreVersion.theirs, '# 传入保留\n');
  await rm(restoreOurs.absolute, { force: true });
  assert.ok((await restoreOurs.service.state()).conflicts.includes(restoreOurs.file));
  const recreated = await restoreOurs.vault.createMarkdown(restoreOurs.file, '# 重新创建的合并结果\n');
  await restoreOurs.service.resolveConflict(restoreOurs.file, restoreVersion.fingerprint, restoreOurs.file,
    { [restoreOurs.file]: recreated.note.revision }, async (file) => (await restoreOurs.vault.read(file))?.revision ?? null);
  assert.equal((await restoreOurs.vault.read(restoreOurs.file))?.text, '# 重新创建的合并结果\n');
  assert.deepEqual((await restoreOurs.service.state()).conflicts, []);

  const addAdd = await makeConflict('双方新增', null, '# 本机新增\n', '# 传入新增\n');
  const addAddVersion = await addAdd.service.conflict(addAdd.file);
  assert.equal(addAddVersion.base, null);
  assert.equal(addAddVersion.ours, '# 本机新增\n');
  assert.equal(addAddVersion.theirs, '# 传入新增\n');
});

test('Git 历史读取当前分支的提交并追踪旧路径，保留 UTF-8 原文', async (test) => {
  const root = await mkdtemp(path.join(tmpdir(), 'MyNode-history-'));
  test.after(() => rm(root, { recursive: true, force: true }));
  const vault = await Vault.open(root);
  const previous = '旧稿 SQL.md';
  const current = '技术资料/数据库笔记.md';
  const original = '\uFEFF# 初稿\r\n\r\nSELECT 1;\r\n';
  const latest = '# 更新\r\n\r\nSELECT 2;\r\n';

  await git(root, 'init', '-q');
  const service = new GitService(vault.root);
  assert.deepEqual(await service.history(current), { entries: [], truncated: false });
  await git(root, 'config', 'user.name', 'MyNode Test');
  await git(root, 'config', 'user.email', 'mynode@example.invalid');
  await git(root, 'config', 'commit.gpgSign', 'false');
  await git(root, 'config', 'core.autocrlf', 'false');
  await writeFile(path.join(root, previous), original);
  await git(root, 'add', '--', previous);
  await git(root, 'commit', '-qm', '记录首版');
  await mkdir(path.join(root, '技术资料'));
  await git(root, 'mv', '--', previous, current);
  await git(root, 'commit', '-qm', '归档路径');
  await writeFile(path.join(root, current), latest);
  await git(root, 'add', '--', current);
  await git(root, 'commit', '-qm', '更新查询');
  const status = await git(root, 'status', '--porcelain');
  const history = await service.history(current);
  assert.equal(history.truncated, false);
  assert.deepEqual(history.entries.map(({ subject, path }) => [subject, path]),
    [['更新查询', current], ['归档路径', current], ['记录首版', previous]]);
  assert.ok(history.entries.every((entry) => !Number.isNaN(Date.parse(entry.date))));
  assert.equal((await service.historyVersion(current, history.entries[2].commit)).text, original);
  assert.equal((await service.historyVersion(current, history.entries[1].commit)).text, original);
  assert.equal((await service.historyVersion(current, history.entries[0].commit)).text, latest);
  assert.equal(await readFile(path.join(root, current), 'utf8'), latest);
  assert.equal(await git(root, 'status', '--porcelain'), status);
  assert.deepEqual(await service.history('未跟踪.md'), { entries: [], truncated: false });
  await assert.rejects(service.history('../外部.md'));
  await assert.rejects(service.historyVersion(current, 'HEAD:数据库笔记.md'), /无效/);
  await assert.rejects(service.historyVersion(current, '0'.repeat(40)), /不在当前文件/);
});

test('工作区布局按库隔离，只保留存在的文档及已知的界面字段', async (test) => {
  const profile = await mkdtemp(path.join(tmpdir(), 'MyNode-layout-'));
  test.after(() => rm(profile, { recursive: true, force: true }));
  const a = path.join(profile, 'vault-a');
  const b = path.join(profile, 'vault-b');
  const c = path.join(profile, 'vault-c');
  await mkdir(a);
  await mkdir(b);
  await mkdir(c);
  const available = [{ name: '目录', path: '目录', children: [
    { name: '白板', path: '目录/白板.canvas' }, { name: '笔记.md', path: '目录/笔记.md' },
  ] }];
  assert.equal(await loadSession(profile, a, available), null);
  await saveSession(profile, a, {
    tabs: [
      { id: 'file:已移动.md', kind: 'document', path: '已移动.md', text: '正文不应写入布局' },
      { id: 'file:目录/白板.canvas', kind: 'document', path: '目录/白板.canvas' },
      { id: 'graph', kind: 'graph', focus: '已移动.md' },
      { id: 'tasks', kind: 'tasks' },
    ],
    active: 'file:已移动.md',
    mode: '分栏',
    panels: { left: false, right: true },
    railCollapsed: true, taskSidebar: false, lastNoteTab: 'graph',
    taskView: { source: 'notes', filter: '未完成', query: '验收', project: '研发', priority: 'medium', draft: '忽略' },
    favorites: ['目录/笔记.md', '目录/白板.canvas', '目录/笔记.md', '不存在.md', '../库外.md', '图片.png'],
    recent: ['目录/白板.canvas', '目录/笔记.md', '目录/白板.canvas', '../库外.md', '图片.png'],
    draft: '草稿不应写入布局',
  });
  await saveSession(profile, b, {
    tabs: [{ id: 'home:6', kind: 'home' }],
    active: 'home:6',
    mode: '阅读',
    panels: { left: true, right: false },
  });
  const restored = await loadSession(profile, a, available);
  assert.deepEqual(restored, {
    tabs: [
      { id: 'file:目录/白板.canvas', kind: 'document', path: '目录/白板.canvas' },
      { id: 'graph', kind: 'graph', focus: null },
      { id: 'tasks', kind: 'tasks' },
    ],
    active: 'file:目录/白板.canvas',
    mode: '分栏',
    panels: { left: false, right: true },
    railCollapsed: true, taskSidebar: false, lastNoteTab: 'graph',
    taskView: { source: 'notes', filter: '未完成', query: '验收', project: '研发', priority: 'medium' },
    favorites: ['目录/笔记.md', '目录/白板.canvas'],
    recent: ['目录/白板.canvas', '目录/笔记.md'],
  });
  const restoredB = await loadSession(profile, b, []);
  assert.equal(restoredB?.active, 'home:6');
  assert.deepEqual(restoredB?.favorites, []);
  assert.deepEqual(restoredB?.recent, []);
  const manyPaths = Array.from({ length: 110 }, (_, index) => `大量/${index}.md`);
  const manyEntries = [{ name: '大量', path: '大量', children: manyPaths.map((path) => ({ name: path, path })) }];
  await saveSession(profile, c, {
    tabs: [{ id: 'home:7', kind: 'home' }], active: 'home:7', mode: '即时预览',
    panels: { left: true, right: true }, favorites: manyPaths, recent: manyPaths.slice(0, 25),
  });
  const restoredC = await loadSession(profile, c, manyEntries);
  assert.equal(restoredC?.favorites.length, 100);
  assert.deepEqual(restoredC?.favorites, manyPaths.slice(0, 100));
  assert.equal(restoredC?.recent.length, 20);
  assert.deepEqual(restoredC?.recent, manyPaths.slice(0, 20));
  const savedFiles = await readdir(path.join(profile, 'workspace-sessions'));
  assert.equal(savedFiles.length, 3);
  let aFile: string | undefined;
  for (const file of savedFiles) {
    const data = await readFile(path.join(profile, 'workspace-sessions', file), 'utf8');
    assert.doesNotMatch(data, /不应写入布局|"draft"|"text"/);
    if (JSON.parse(data).favorites?.includes('目录/笔记.md')) aFile = file;
  }
  assert.ok(aFile);
  // 版本 1 中没有快捷入口字段的旧布局仍可恢复，并从空列表开始。
  const legacy = JSON.parse(await readFile(path.join(profile, 'workspace-sessions', aFile), 'utf8'));
  delete legacy.railCollapsed;
  delete legacy.taskSidebar;
  delete legacy.taskView;
  delete legacy.lastNoteTab;
  delete legacy.favorites;
  delete legacy.recent;
  await writeFile(path.join(profile, 'workspace-sessions', aFile), JSON.stringify(legacy));
  const restoredLegacy = await loadSession(profile, a, available);
  assert.equal(restoredLegacy?.railCollapsed, false);
  assert.equal(restoredLegacy?.taskSidebar, true);
  assert.equal(restoredLegacy?.lastNoteTab, null);
  assert.deepEqual(restoredLegacy?.taskView, { source: 'inbox', filter: '全部', project: '', query: '', priority: '' });
  assert.deepEqual(restoredLegacy?.favorites, []);
  assert.deepEqual(restoredLegacy?.recent, []);
  // 损坏配置回退到首次打开的布局。
  for (const file of savedFiles) await writeFile(path.join(profile, 'workspace-sessions', file), '{broken');
  assert.equal(await loadSession(profile, a, available), null);
});

