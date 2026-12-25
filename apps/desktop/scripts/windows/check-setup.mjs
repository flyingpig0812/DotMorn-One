import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const [artifact, program, hash] = process.argv.slice(2);
const { version } = JSON.parse(await fs.readFile(new URL('../../package.json', import.meta.url), 'utf8'));
const file = await fs.realpath(artifact);
const digest = async (p) =>
  createHash('sha256')
    .update(await fs.readFile(p))
    .digest('hex');
if (path.basename(file) !== `DotMorn-One-${version}-win-x64-Setup.exe` || (await digest(file)) !== hash.toLowerCase())
  throw Error('候选校验失败');
const dir = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'DotMorn-One-QA-install-')));
const exe = path.join(dir, 'DotMorn One.exe'),
  uninstaller = path.join(dir, 'Uninstall.exe');
const run = (bin, args) => execFileSync(bin, args, { windowsHide: true, timeout: 120000, stdio: 'inherit' });
const marker = path.join(dir, '.dotmorn-one-qa');
await fs.writeFile(marker, 'QA', { flag: 'wx' });
const sentinel = path.join(dir, 'personal.md');
await fs.writeFile(sentinel, '保留样本', { flag: 'wx' });
console.log('隔离目录已准备，不创建注册表和快捷方式。');
try {
  for (let i = 0; i < 2; i++) {
    assert.equal(await fs.readFile(marker, 'utf8'), 'QA');
    const legacy = path.join(dir, 'DotTask.exe');
    if (i) {
      await fs.rename(exe, legacy);
      await fs.writeFile(path.join(dir, '.dottask-install'), 'DotTask 0.12.3');
    }
    run(file, ['/S', '/D=' + dir]);
    if (i) {
      assert.equal(await digest(legacy), await digest(exe));
      assert.equal(await fs.readFile(path.join(dir, '.dottask-install'), 'utf8'), 'DotTask ' + version);
    }
    for (const item of await fs.readdir(program, { recursive: true, withFileTypes: true })) {
      if (item.isDirectory()) continue;
      const p = path.join(item.parentPath, item.name);
      assert.equal(await digest(p), await digest(path.join(dir, path.relative(program, p))));
    }
    run(process.execPath, ['scripts/windows/check-launch.mjs', exe]);
    console.log(i ? '旧版覆盖安装文件校验及启动通过' : '首次安装文件校验及启动通过');
  }
  assert.equal(await fs.readFile(marker, 'utf8'), 'QA');
  assert.equal(await fs.realpath(uninstaller), uninstaller);
  await new Promise(resolve => setTimeout(resolve,1500));
  run(uninstaller, ['/S']);
  const deadline = Date.now() + 60000;
  while (
    Date.now() < deadline &&
    ((await fs.stat(exe).then(
      () => true,
      () => false,
    )) ||
      (await fs.stat(uninstaller).then(
        () => true,
        () => false,
      )))
  )
    await new Promise((r) => setTimeout(r, 200));
  assert.equal(await fs.readFile(sentinel, 'utf8'), '保留样本');
  assert.deepEqual((await fs.readdir(dir)).sort(), ['.dotmorn-one-qa', 'personal.md']);
  console.log('静默卸载仅移除程序，额外样本保留');
  // 仅移除本脚本自己创建的两份样本，目录非空时停止。
  await fs.unlink(marker);
  await fs.unlink(sentinel);
  await fs.rmdir(dir);
} catch (e) {
  console.error('隔离演练失败，保留诊断现场', dir);
  throw e;
}
