import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { under, type MovePreview, type MoveRequest, type TrashItem } from '../../../src/shared/file-management.ts';
import { movedPath, planReferences } from './references.ts';
import { validateSegment, vaultChild, type Vault } from './vault.ts';

function missing(error: unknown) {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

async function inspect(file: string) {
  return fs.lstat(file).catch((error) => { if (missing(error)) return null; throw error; });
}

async function ensureVacant(destination: string) {
  if (await inspect(destination)) throw new Error('目标位置已有同名文件或文件夹。');
}

function within(child: string, parent: string) {
  const relative = path.relative(parent, child);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}

async function manifest(file: string, afterCopyCheck = false): Promise<unknown> {
  const info = await fs.lstat(file, { bigint: true });
  if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile())) {
    throw new Error('目标包含符号链接、目录联接或特殊文件，无法处理。');
  }
  if (info.isFile()) {
    if (!afterCopyCheck) return [info.size, info.ino, info.mtimeNs, info.ctimeNs].map(String);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest('hex');
  }
  const children = (await fs.readdir(file)).sort();
  const result = [];
  for (const name of children) result.push([name, await manifest(path.join(file, name), afterCopyCheck)]);
  return result;
}

async function publish(source: string, destination: string, folder: boolean) {
  if (folder) {
    // Windows 的目录重命名拒绝已有目录。其他平台以独占创建目录的方式发布。
    if (process.platform !== 'win32') throw Object.assign(new Error('需要逐文件复制目录。'), { code: 'EXDEV' });
    await fs.rename(source, destination);
  } else {
    // 硬链接原子占用目标名。外部程序即使刚创建同名文件，也不会被覆盖。
    await fs.link(source, destination);
    try {
      await fs.unlink(source);
    } catch (error) {
      await fs.unlink(destination);
      throw error;
    }
  }
}

async function copyExclusive(source: string, destination: string, folder: boolean) {
  if (folder) {
    await fs.mkdir(destination);
    try {
      for (const name of await fs.readdir(source)) {
        const child = path.join(source, name);
        const info = await fs.lstat(child);
        if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile())) {
          throw new Error('复制过程中发现目录联接或特殊文件。');
        }
        await copyExclusive(child, path.join(destination, name), info.isDirectory());
      }
    } catch (error) {
      await fs.rm(destination, { recursive: true, force: true });
      throw error;
    }
  } else {
    await fs.copyFile(source, destination, constants.COPYFILE_EXCL);
  }
}

async function relocate(source: string, destination: string, folder: boolean) {
  await ensureVacant(destination);
  try {
    await publish(source, destination, folder);
    return;
  } catch (error) {
    if (!['EXDEV', 'ENOTSUP', 'ENOSYS', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
  }

  // 跨磁盘时先暂存原件。目标完整写入且核对前，原件始终保留。
  const staging = await fs.mkdtemp(path.join(path.dirname(source), '.mynode-transfer-'));
  const held = path.join(staging, 'original');
  try {
    await fs.rename(source, held);
  } catch (error) {
    await fs.rmdir(staging).catch(() => {});
    throw error;
  }
  let copied = false;
  try {
    const original = JSON.stringify(await manifest(held));
    await copyExclusive(held, destination, folder);
    copied = true;
    const sourceContents = JSON.stringify(await manifest(held, true));
    const copiedContents = JSON.stringify(await manifest(destination, true));
    if (original !== JSON.stringify(await manifest(held)) || sourceContents !== copiedContents) {
      throw new Error('复制期间文件发生变化。');
    }
  } catch (error) {
    if (copied) await fs.rm(destination, { recursive: folder, force: true }).catch(() => {});
    try {
      await ensureVacant(source);
      await fs.rename(held, source);
      await fs.rmdir(staging).catch(() => {});
    } catch {
      throw new Error('移动失败，原件保存在临时目录：' + staging);
    }
    throw error;
  }
  await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
}

export class FileManagement {
  private preview: { request: MoveRequest; fingerprint: string; token: string } | null = null;
  private readonly trashRoot: string;

  private readonly vault: Vault;
  private readonly userData: string;

  constructor(vault: Vault, userData: string) {
    this.vault = vault;
    this.userData = userData;
    const identity = createHash('sha256').update(process.platform === 'win32' ? vault.root.toLowerCase() : vault.root).digest('hex');
    this.trashRoot = path.join(userData, 'file-trash', identity);
  }

  async createFolder(folder: string, name: string) {
    if (typeof name !== 'string') throw new Error('无效的文件夹名称。');
    const relative = vaultChild(folder, name.trim());
    const file = await this.vault.resolve(relative, true);
    await ensureVacant(file);
    await fs.mkdir(file);
  }

  private async movePlan(request: MoveRequest) {
    if (!request || typeof request.name !== 'string' || typeof request.from !== 'string') {
      throw new Error('无效的移动请求。');
    }
    const { from } = request;
    await this.vault.guardInbox(from);
    const source = await this.vault.resolve(from);
    const info = await fs.lstat(source);
    const folder = info.isDirectory();
    const name = request.name.trim();
    const extension = folder ? '' : path.posix.extname(from);
    const withExtension = extension && !name.toLowerCase().endsWith(extension.toLowerCase()) ? name + extension : name;
    const to = vaultChild(request.folder, withExtension);
    if (from === to) throw new Error('请选择新的名称或目标文件夹。');
    const destination = await this.vault.resolve(to, true);
    if (folder && within(destination, source) && destination.toLowerCase() !== source.toLowerCase()) {
      throw new Error('不能把文件夹移到其子目录。');
    }
    const caseOnly = process.platform === 'win32' && source !== destination &&
      path.dirname(source) === path.dirname(destination) && source.toLowerCase() === destination.toLowerCase();
    if (!caseOnly) await ensureVacant(destination);
    const tree = await manifest(source);
    const plan = await planReferences(this.vault, from, to);
    const fingerprint = createHash('sha256').update(JSON.stringify([from, to, tree, plan.fingerprint])).digest('hex');
    return { from, to, source, destination, folder, caseOnly, ...plan, fingerprint };
  }

  async previewMove(request: MoveRequest): Promise<MovePreview> {
    this.preview = null;
    const plan = await this.movePlan(request);
    const token = randomUUID();
    this.preview = { request, fingerprint: plan.fingerprint, token };
    return { token, from: plan.from, to: plan.to,
      changes: plan.rewrites.map(({ path, count }) => ({ path, count })), warnings: plan.warnings };
  }

  async move(token: string) {
    const preview = this.preview;
    this.preview = null;
    if (!preview || preview.token !== token) throw new Error('预览已过期，请重新检查。');
    const plan = await this.movePlan(preview.request);
    if (plan.fingerprint !== preview.fingerprint) throw new Error('文件或引用自预览后发生变化，请重新预览。');
    for (const change of plan.rewrites) {
      const file = await this.vault.resolve(change.path);
      if (((await fs.stat(file)).mode & 0o222) === 0) throw new Error('无法更新只读文件：' + change.path);
      if (Buffer.byteLength(change.text) > 4 * 1024 * 1024) throw new Error('更新后文件超过 4 MiB：' + change.path);
    }

    await this.vault.snapshot?.('移动到 '+plan.to,[plan.from,...plan.rewrites.map(c=>c.path)]);
    if((await this.movePlan(preview.request)).fingerprint!==plan.fingerprint)throw Error('快照期间原文变化。');
    const movePath = async (source: string, destination: string) => {
      if (!plan.caseOnly) return relocate(source, destination, plan.folder);
      const staging = await fs.mkdtemp(path.join(path.dirname(source), '.mynode-rename-'));
      const temporary = path.join(staging, 'original');
      try {
        await fs.rename(source, temporary);
        try { await relocate(temporary, destination, plan.folder); }
        catch (error) {
          await ensureVacant(source);
          await fs.rename(temporary, source);
          throw error;
        }
      } finally {
        await fs.rmdir(staging).catch(() => {});
      }
    };

    const written: Array<{ path: string; text: string; revision: string }> = [];
    await movePath(plan.source, plan.destination);
    try {
      for (const change of plan.rewrites) {
        const next = movedPath(change.path, plan.from, plan.to);
        const result = await this.vault.save(next, change.text, change.note.revision);
        if (!result.ok) throw new Error('引用文件已被其他程序修改：' + next);
        written.push({ path: next, text: change.note.text, revision: result.note.revision });
      }
    } catch (error) {
      const unresolved: string[] = [];
      for (const item of written.reverse()) {
        const result = await this.vault.save(item.path, item.text, item.revision).catch(() => null);
        if (!result?.ok) unresolved.push(item.path);
      }
      await movePath(plan.destination, plan.source).catch(() => { unresolved.push(plan.to); });
      if (unresolved.length) throw new Error('移动中断，以下路径需要核对：' + unresolved.join('、'), { cause: error });
      throw error;
    }
    await this.vault.statisticsMove?.(plan.from,plan.to).catch(()=>{this.vault.statisticsFailed=true});
    return { from: plan.from, to: plan.to, affected: plan.rewrites.map((item) => movedPath(item.path, plan.from, plan.to)) };
  }

  private async store(create: boolean) {
    if (within(this.trashRoot, this.vault.root)) throw new Error('应用回收目录位于当前笔记库中，请为笔记库选择单独文件夹。');
    if (create) await fs.mkdir(this.trashRoot, { recursive: true });
    const root = await fs.realpath(this.trashRoot).catch((error) => { if (missing(error)) return null; throw error; });
    if (root && within(root, this.vault.root)) throw new Error('应用回收目录位于当前笔记库中，请为笔记库选择单独文件夹。');
    return root;
  }

  async trash(from: string) {
    await this.vault.guardInbox(from);
    this.preview = null;
    const source = await this.vault.resolve(from);
    const folder = (await fs.lstat(source)).isDirectory();
    await manifest(source);
    await this.vault.snapshot?.('回收',[from]);
    const root = (await this.store(true))!;
    const item: TrashItem = { id: randomUUID(), path: from, deletedAt: new Date().toISOString(), folder };
    const directory = path.join(root, item.id);
    await fs.mkdir(directory);
    try {
      await fs.writeFile(path.join(directory, 'item.json'), JSON.stringify(item), { flag: 'wx' });
      await relocate(source, path.join(directory, 'payload'), folder);
      return item.id;
    } catch (error) {
      await fs.unlink(path.join(directory, 'item.json')).catch(() => {});
      await fs.rmdir(directory).catch(() => {});
      throw error;
    }
  }

  private async readTrash(root: string, id: string) {
    if (!/^[0-9a-f-]{36}$/u.test(id)) throw new Error('无效的回收记录。');
    const directory = path.join(root, id);
    const folder = await inspect(directory);
    if (!folder?.isDirectory() || await fs.realpath(directory) !== directory) throw new Error('找不到回收记录。');
    const record = path.join(directory, 'item.json');
    if (!(await inspect(record))?.isFile()) throw new Error('找不到回收记录。');
    const item: TrashItem = JSON.parse(await fs.readFile(record, 'utf8'));
    const source = path.join(directory, 'payload');
    const payload = await inspect(source);
    if (item?.id !== id || typeof item.path !== 'string' || typeof item.deletedAt !== 'string' ||
        !payload || payload.isSymbolicLink() || item.folder !== payload.isDirectory()) throw new Error('回收记录不完整。');
    return { directory, record, source, item };
  }

  async listTrash() {
    const root = await this.store(false);
    if (!root) return [];
    const result: TrashItem[] = [];
    for (const id of await fs.readdir(root)) {
      const value = await this.readTrash(root, id).catch(() => null);
      if (value) result.push(value.item);
    }
    return result.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  /** 仅删除用户看到并确认的单条记录。原路径只用于核对，绝不用于定位删除目标。 */
  async purgeTrash(expected: TrashItem) {
    if (!expected || typeof expected.id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(expected.id)) {
      throw new Error('无效的回收记录。');
    }
    const root = await this.store(false);
    if (!root) throw new Error('找不到回收记录。');
    // 单独解析配置根目录，拒绝 file-trash 或库目录被联接到另一个位置。
    const allowed = path.join(await fs.realpath(this.userData), 'file-trash', path.basename(this.trashRoot));
    if (path.relative(allowed, root) !== '' || within(this.vault.root, root)) {
      throw new Error('回收站位置异常，已停止删除。');
    }
    const { directory, record, source, item } = await this.readTrash(root, expected.id);
    if (item.path !== expected.path || item.deletedAt !== expected.deletedAt || item.folder !== expected.folder) {
      throw new Error('回收记录已变化，请重新确认。');
    }
    if ((await fs.readdir(directory)).some(name => name !== 'payload' && name !== 'item.json')) {
      throw new Error('回收记录包含非预期文件，已停止删除。');
    }
    // 先检查整个目录树，遇到符号链接、目录联接或特殊文件时不开始删除。
    await manifest(source);
    try {
      await fs.rm(source, { recursive: item.folder, maxRetries: 2, retryDelay: 100 });
    } catch (error) {
      throw new Error(item.folder
        ? '文件夹未能完整删除，部分内容可能已移除。请检查文件占用和权限。'
        : '无法彻底删除文件，请检查文件占用和权限。', { cause: error });
    }
    // 不对记录目录执行递归删除，避免误删操作期间意外出现的其他文件。
    try {
      await fs.unlink(record);
      await fs.rmdir(directory);
    } catch (error) {
      throw new Error('内容已彻底删除，但回收记录未清理完毕。请检查回收站目录权限。', { cause: error });
    }
  }

  async restoreTrash(id: string, alternate?: string) {
    this.preview = null;
    const root = await this.store(false);
    if (!root || typeof id !== 'string' || (alternate !== undefined && typeof alternate !== 'string')) {
      throw new Error('无效的恢复请求。');
    }
    const { directory, record, source, item } = await this.readTrash(root, id);
    const relative = alternate?.trim() || item.path;
    if (!item.folder && path.posix.extname(item.path).toLowerCase() !== path.posix.extname(relative).toLowerCase()) {
      throw new Error('恢复时请保留文件原扩展名。');
    }
    const parts = relative.split('/');
    parts.forEach(validateSegment);
    for (let i = 1; i < parts.length; i++) {
      const folder = await this.vault.resolve(parts.slice(0, i).join('/'), true);
      await fs.mkdir(folder).catch((error) => { if (error.code !== 'EEXIST') throw error; });
      if (!(await fs.lstat(folder)).isDirectory()) throw new Error('恢复路径中存在同名文件。');
    }
    const destination = await this.vault.resolve(relative, true);
    await manifest(source);
    await relocate(source, destination, item.folder);
    await fs.unlink(record).catch(() => {});
    await fs.rmdir(directory).catch(() => {});
    return relative;
  }
}
