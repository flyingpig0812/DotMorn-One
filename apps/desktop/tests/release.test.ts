import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { checkRelease, verifyArtifact, preserveProfile } from './reference/main/updates.ts';
import { diagnostics } from '../src/shared/release.ts';
test('手动检查只读可信格式的清单，来源和网络失败均可重试', async () => {
  const addr = 'https://example.invalid/latest.json';
  const local =
    (version: string): typeof fetch =>
    async () =>
      Response.json({ version, product: 'DotMorn One', arch: 'x64' });
  await assert.rejects(checkRelease('', '0.36.0', local('0.36.1')), /未配置/);
  await assert.rejects(checkRelease('http://example.invalid/', '0.36.0', local('0.36.0')), /HTTPS/);
  assert.equal((await checkRelease(addr, '0.36.0', local('0.36.0'))).newer, false);
  await assert.rejects(
    checkRelease(addr, '0.36.0', async () => Response.json({ version: '0.37.0', product: 'Other' })),
    /清单/,
  );
  await assert.rejects(
    checkRelease(
      addr,
      '0.36.0',
      async (_, o) =>
        new Promise((_, fail) => {
          o!.signal!.addEventListener('abort', () => fail(Error()));
          setTimeout(() => fail(Error()), 50);
        }),
      2,
    ),
    /超时/,
  );
  assert.equal((await checkRelease(addr, '0.36.0', local('0.36.1'))).newer, true);
  const info = diagnostics({
    version: '0.36.0',
    electron: '45',
    profile: '本机目录',
    program: '程序目录',
    arch: 'x64',
    node: '24',
    platform: 'win32',
    chrome: 'M',
    pending: true,
    upgrade: '个人路径',
  });
  assert.doesNotMatch(JSON.stringify(info), /目录|路径/);
});
test('配置备份幂等，包校验异常不替换文件', async (t) => {
  const temp = await fs.mkdtemp(path.join(tmpdir(), 'dt-upgrade-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const file = path.join(temp, 'appearance.json'),
    content = '{"theme":"light"}';
  await fs.writeFile(file, content);
  await preserveProfile(temp, '0.36.0', 'sample');
  const expected = createHash('sha256').update(content).digest('hex');
  assert.equal(await verifyArtifact(file, expected), true);
  await fs.writeFile(file, '{}');
  assert.equal(await verifyArtifact(file, expected), false);
  assert.equal(await fs.readFile(file, 'utf8'), '{}');
  await preserveProfile(temp, '0.36.0', 'sample');
  assert.equal(await fs.readFile(path.join(temp, 'upgrade-backups/0.36.0/appearance.json'), 'utf8'), content);
});
