import { readFile, writeFile, stat } from 'node:fs/promises';
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filename, versionPattern } from '../src/shared/update.ts';

async function describe(directory, version, type) {
  const linux = type === 'deb' || type === 'appimage';
  const name = linux
    ? 'DotMorn-One-' + version + '-linux-x64.' + (type === 'deb' ? 'deb' : 'AppImage')
    : filename(version, type);
  const file = path.join(directory, name);
  const { size } = await stat(file);
  if (!size || size > 2147483648) throw Error('安装包大小异常');
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return { type, name, size, sha256: digest.digest('hex') };
}

export async function manifest(directory, version, notes, privateKey, publicKey) {
  if (!versionPattern.test(version) || !privateKey || !publicKey) throw Error('签名配置或版本号缺失');
  const secret = createPrivateKey(privateKey.replaceAll('\\n', '\n'));
  const pub = createPublicKey(publicKey.replaceAll('\\n', '\n'));
  if (secret.asymmetricKeyType !== 'ed25519' || pub.asymmetricKeyType !== 'ed25519')
    throw Error('更新签名需要 Ed25519 密钥');

  async function emit(name, data) {
    const raw = Buffer.from(JSON.stringify(data, null, 2) + '\n');
    if (raw.length > 262144) throw Error('更新清单超过客户端大小上限');
    const signature = sign(null, raw, secret);
    if (!verify(null, raw, pub, signature)) throw Error('签名与客户端公钥不匹配');
    await writeFile(path.join(directory, name), raw, { flag: 'wx' });
    await writeFile(path.join(directory, name + '.sig'), signature, { flag: 'wx' });
  }

  const common = {
    product: 'DotMorn One',
    runtime: 'tauri',
    version,
    date: new Date().toISOString(),
    notes: notes.trim().slice(0, 48000),
  };
  const platforms = {};
  for (const [id, types] of Object.entries({
    'windows-x64': ['setup', 'portable', 'zip'],
    'linux-x64': ['deb', 'appimage'],
  })) {
    platforms[id] = { assets: await Promise.all(types.map((type) => describe(directory, version, type))) };
  }
  await emit('dotmorn-one.json', {
    ...common,
    schemaVersion: 2,
    channel: version.includes('-') ? 'preview' : 'stable',
    minSupportedVersion: '0.14.0',
    platforms,
  });

  // Only 0.14.0 requires the signed single-platform protocol for its next hop.
  if (version === '0.14.1') {
    for (const [id, platform, name] of [
      ['windows-x64', 'win32', 'dotmorn-one-tauri.json'],
      ['linux-x64', 'linux', 'dotmorn-one-tauri-linux.json'],
    ]) {
      const assets = platforms[id].assets.map(({ name, size, sha256 }) => ({ name, size, sha256 }));
      await emit(name, { ...common, platform, arch: 'x64', assets });
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, version, notes] = process.argv.slice(2);
  await manifest(
    dir,
    version,
    await readFile(notes, 'utf8'),
    process.env.DOTMORN_UPDATE_PRIVATE_KEY,
    process.env.DOTMORN_UPDATE_PUBLIC_KEY,
  );
}
