import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import lockfile from 'proper-lockfile';
import { grants, initial, type Policy } from '../../../src/shared/mcp.ts';
import { validateSegment } from '../main/vault.ts';

export const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
export const directory = (profile: string) => path.join(profile, 'MCP');
export async function read<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
    throw Error('本地配置损坏，请检查文件。');
  }
}
export async function write(file: string, value: unknown) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
  try {
    await fs.rename(tmp, file);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
// 桌面写队列和所有 stdio 子进程共用一把锁。锁目录由 proper-lockfile 续期。
export async function exclusive<T>(profile: string, run: () => Promise<T>) {
  const dir = directory(profile);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const release = await lockfile.lock(dir, {
    stale: 30000,
    retries: { retries: 65, minTimeout: 35, maxTimeout: 300 },
  });
  try {
    return await run();
  } finally {
    await release();
  }
}
export const fold = (p: string) => p.normalize('NFC').toLowerCase();
export function safe(p: string) {
  if (!p || typeof p !== 'string' || p.length > 1024 || /~\d/.test(p)) throw Error('路径无效');
  p.split('/').forEach(validateSegment);
  return p;
}
export function checked(p: Policy): Policy {
  if (
    typeof p.enabled !== 'boolean' ||
    typeof p.root !== 'string' ||
    !Array.isArray(p.rights) ||
    p.rights.some((k) => !Object.hasOwn(grants, k))
  )
    throw Error('授权无效');
  return { enabled: p.enabled, root: p.root, rights: p.rights, allow: p.allow.map(safe), deny: p.deny.map(safe) };
}
export const policyFile = (profile: string) => path.join(directory(profile), 'policy.json');
export const policy = async (profile: string) => checked(await read(policyFile(profile), initial));
export function permitted(p: Policy, file: string) {
  const name = fold(safe(file));
  const matches = (item: string) => name === fold(item) || name.startsWith(fold(item) + '/');
  return !p.deny.some(matches) && (!p.allow.length || p.allow.some(matches));
}
export const projectFile = (profile: string, root: string) =>
  path.join(directory(profile), 'projects-' + hash(root) + '.json');
export const projects = (profile: string, root: string) => read<string[]>(projectFile(profile, root), []);
export class Problem extends Error {}
export function fail(message: string): never {
  throw new Problem(message);
}
export const conflict = () => fail('冲突：文件已变化或存在未保存编辑，请刷新后重试。');
export async function guard(profile: string, root: string, files: string[]) {
  const live = await read<{ pid: number; root: string; paths: string[] } | null>(
    path.join(directory(profile), 'editing.json'),
    null,
  );
  if (!live || live.root !== root || !live.paths.some((p) => files.some((f) => fold(f) === fold(p)))) return;
  try {
    process.kill(live.pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ESRCH') return;
  }
  conflict();
}
