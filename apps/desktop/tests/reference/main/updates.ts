import { promises as fs, createReadStream } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { releaseData, validVersion } from '../../../src/shared/release.ts';

// 版本检查只读取受限的 JSON，由用户手动指定 HTTPS 地址。不跟随跳转，不拉取程序。
export async function checkRelease(
  url: string,
  current: string,
  request: typeof fetch = fetch,
  timeout = 6000,
) {
  if (!url) throw Error('未配置发布源，请向发布者获取正式清单地址。');
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw Error('请输入 HTTPS 清单地址');
  }
  if (
    url.length > 1024 ||
    target.protocol !== 'https:' ||
    target.username ||
    target.password ||
    target.search ||
    target.hash
  )
    throw Error('仅支持不含账号、参数和片段的 HTTPS 地址');
  let body = '';
  try {
    const res = await request(target, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok || !res.body || Number(res.headers.get('content-length')) > 16384) throw Error();
    const reader = res.body.getReader(),
      decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      body += decoder.decode(value, { stream: true });
      if (body.length > 16384) {
        await reader.cancel();
        throw Error();
      }
    }
    body += decoder.decode();
  } catch {
    throw Error('清单不可用、过大或连接超时。请核对来源后重试。');
  }
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw Error('返回的内容不是有效清单');
  }
  return releaseData(parsed, current);
}
export async function verifyArtifact(file: string, digest: string) {
  if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/i.test(digest)) throw Error('请输入 64 位 SHA-256');
  const st = await fs.lstat(file);
  if (!st.isFile() || st.isSymbolicLink()) throw Error('请选择普通文件');
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest('hex') === digest.toLowerCase();
}
export async function preserveProfile(profile: string, version: string, exe: string, fresh=false) {
  if (!validVersion(version)) throw Error('版本无效');
  const dest = path.join(profile, 'upgrade-backups', fresh?version+'-'+randomUUID():version),
    marker = path.join(dest, 'snapshot.json');
  try {
    if ((await fs.stat(marker)).isFile()) return '已保留该版本首次启动时的本机配置副本';
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  const tmp = dest + '.pending-' + randomUUID();
  await fs.mkdir(tmp, { recursive: true });
  const copied: string[] = [];
  for (const name of [
    'tray.json','updates/state.json',
    'appearance.json',
    'quick-add.json',
    'save-settings.json',
    'workspace.json',
    'frames.json',
    'recent-vaults.json',
    'workspace-sessions',
  ]) {
    const src = path.join(profile, name);
    const stat = await fs.lstat(src).catch((e) => {
      if (e.code === 'ENOENT') return null;
      throw e;
    });
    if (!stat || stat.isSymbolicLink()) continue;
    const files = stat.isDirectory()
      ? (await fs.readdir(src)).filter((p) => /^[a-f\d-]+\.json$/i.test(p)).map((p) => path.join(name, p))
      : [name];
    for (const file of files) {
      const full = path.join(profile, file),
        st = await fs.lstat(full);
      if (st.isSymbolicLink() || !st.isFile() || st.size > 2 * 1024 * 1024) throw Error('配置不可复制');
      const data = await fs.readFile(full),
        out = path.join(tmp, file);
      await fs.mkdir(path.dirname(out), { recursive: true });
      await fs.writeFile(out, data, { flag: 'wx', flush: true });
      if (!(await fs.readFile(out)).equals(data)) throw Error('配置校验失败');
      copied.push(file);
    }
  }
  await fs.writeFile(
    path.join(tmp, 'snapshot.json'),
    JSON.stringify({ version, exe, copied, time: new Date().toISOString() }),
    { flag: 'wx', flush: true },
  );
  await fs.rename(tmp, dest);
  return '本机已保留 ' + copied.length + ' 份原配置文件，未修改笔记';
}
