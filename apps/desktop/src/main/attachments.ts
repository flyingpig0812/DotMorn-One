import {assetFolder,type AssetRule} from '../shared/library.ts';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { attachmentType, type Attachment, type AttachmentInput } from '../shared/file-management.ts';
import { relativeLink, relativeTarget } from './references.ts';
import { validateSegment, type Vault } from './vault.ts';

const maximum = 12 * 1024 * 1024;

export async function importAttachments(vault: Vault, note: string, items: AttachmentInput[], rule:AssetRule="Assets"): Promise<Attachment[]> {
  if (!/\.md$/iu.test(note) || !Array.isArray(items) || !items.length || items.length > 12) {
    throw new Error('请在 Markdown 笔记中一次添加 1 到 12 个附件。');
  }
  await vault.resolve(note);
  let total = 0;
  for (const item of items) {
    if (!item || typeof item.name !== 'string' || !attachmentType(item.name) ||
        !(item.bytes instanceof Uint8Array) || item.bytes.length > maximum) {
      throw new Error('附件格式不受支持，或单个附件超过 12 MiB。');
    }
    validateSegment(item.name);
    total += item.bytes.length;
  }
  if (total > 24 * 1024 * 1024) throw new Error('单次导入不能超过 24 MiB。');

  if(!['Assets','here','named'].includes(rule))throw Error('附件目录规则无效');
  const directory=assetFolder(note,rule);
  const folder=directory?await vault.resolve(directory,true):vault.root;
  await fs.mkdir(folder).catch((error) => { if (error.code !== 'EEXIST') throw error; });
  const imported: Attachment[] = [];
  const created: string[] = [];
  try {
    for (const { name, bytes } of items) {
      const extension = path.extname(name);
      const stem = name.slice(0, -extension.length);
      for (let number = 1; ; number++) {
        const filename = (number === 1 ? stem : stem + ' (' + number + ')') + extension;
        const relative = (directory?directory+'/':'') + filename;
        const file = await vault.resolve(relative, true);
        const handle = await fs.open(file, 'wx').catch((error) => {
          if (error.code === 'EEXIST') return null;
          throw error;
        });
        if (!handle) continue;
        created.push(file);
        try {
          await handle.writeFile(bytes);
          await handle.sync();
        } finally {
          await handle.close();
        }
        imported.push({ path: relativeLink(note, relative), label: filename, image: attachmentType(filename) === 'image' });
        break;
      }
    }
    return imported;
  } catch (error) {
    await Promise.allSettled(created.map((file) => fs.unlink(file)));
    throw error;
  }
}

export async function attachmentFile(vault: Vault, note: string, href: string) {
  const target = relativeTarget(note, href);
  if (!target || !attachmentType(target.path) || target.suffix) return null;
  const file = await vault.resolve(target.path);
  return (await fs.stat(file)).isFile() ? file : null;
}
