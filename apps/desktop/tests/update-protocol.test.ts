import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify, createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
// @ts-expect-error The release entry point runs directly under Node.
import { manifest } from '../scripts/generate-update-manifest.mjs';
import { authenticate } from './reference/main/update-download.ts';

for (const version of ['0.14.1', '0.14.2', '0.15.0-rc.1']) {
  test('signed desktop feed ' + version, async (t) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'dotmorn-sign-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const sign = () => manifest(dir, version, '示例', privateKey.export({ type: 'pkcs8', format: 'pem' }), pub);
    const file = (name: string) => path.join(dir, name);
    await assert.rejects(sign(), /ENOENT/);
    const suffixes = ['win-x64-Setup.exe', 'win-x64.exe', 'win-x64.zip', 'linux-x64.deb', 'linux-x64.AppImage'];
    const names = suffixes.map((suffix) => 'DotMorn-One-' + version + '-' + suffix);
    for (const name of names) await writeFile(file(name), name);
    await sign();
    async function load(name: string) {
      const raw = await readFile(file(name));
      const sig = await readFile(file(name + '.sig'));
      assert.ok(verify(null, raw, pub, sig));
      return { raw, sig, data: JSON.parse(raw.toString()) };
    }
    const { raw, sig, data } = await load('dotmorn-one.json');
    assert.equal(data.schemaVersion, 2);
    assert.equal(data.channel, version.includes('-') ? 'preview' : 'stable');
    assert.equal(data.minSupportedVersion, '0.14.0');
    assert.equal(data.version, version);
    assert.equal(data.notes, '示例');
    assert.throws(() => authenticate(raw, sig, pub, '0.13.1', 'setup', 'preview', version), /不匹配/);
    for (const [id, suffix, platform, kinds, offset] of [
      ['windows-x64', '', 'win32', ['setup', 'portable', 'zip'], 0],
      ['linux-x64', '-linux', 'linux', ['deb', 'appimage'], 3],
    ] as const) {
      const expected = kinds.map((type, index) => {
        const name = names[offset + index];
        return { type, name, sha256: createHash('sha256').update(name).digest('hex'), size: name.length };
      });
      assert.deepEqual(data.platforms[id].assets, expected);
      const old = 'dotmorn-one-tauri' + suffix + '.json';
      if (version === '0.14.1') {
        const legacy = (await load(old)).data;
        assert.equal(legacy.platform, platform);
        assert.equal(legacy.runtime, 'tauri');
        assert.equal(legacy.arch, 'x64');
        assert.deepEqual(
          legacy.assets,
          expected.map(({ name, sha256, size }) => ({ name, sha256, size })),
        );
      } else {
        await assert.rejects(readFile(file(old)), /ENOENT/);
        await assert.rejects(readFile(file(old + '.sig')), /ENOENT/);
      }
    }
  });
}
