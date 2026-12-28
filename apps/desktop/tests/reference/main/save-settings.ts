import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { defaultSaves, validSettings, type SaveSettings } from '../../../src/shared/drafts.ts';

// 同目录内写新文件再替换，写入失败时保留上一次完整记录。
export async function writeLocalJSON(file: string, value: unknown) {
  const temp = path.join(path.dirname(file), '.' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(temp, JSON.stringify(value), { flag:'wx', mode:0o600, flush:true });
    await fs.rename(temp, file);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}

export async function readSaveSettings(profile: string): Promise<SaveSettings> {
  try {
    const value = JSON.parse(await fs.readFile(path.join(profile,'save-settings.json'),'utf8'));
    if (!validSettings(value)) throw Error('保存设置不完整。');
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...defaultSaves };
    throw Error('保存设置读取失败，已暂停自动保存。请检查设置并重新保存。');
  }
}

export async function writeSaveSettings(profile: string, value: SaveSettings) {
  if (!validSettings(value)) throw Error('无效的保存设置。');
  const { automatic, seconds, protect, prompt, showStatus } = value;
  await fs.mkdir(profile, {recursive:true});
  await writeLocalJSON(path.join(profile,'save-settings.json'), {automatic,seconds,protect,prompt,showStatus});
}
