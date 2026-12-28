import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { under } from '../../../src/shared/file-management.ts';
import type { DraftAction, DraftInfo, DraftInput, DraftKey, DraftList, DraftPreview, DraftOutcome, StoredDraft } from '../../../src/shared/drafts.ts';
import { validateSegment, type Vault } from './vault.ts';
import { writeLocalJSON } from './save-settings.ts';

const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT';
const maxRecord = 32 * 1024 * 1024;

function validKey(key: DraftKey) {
  if (!key || typeof key.documentId !== 'string' || !idPattern.test(key.documentId) ||
      !Number.isSafeInteger(key.sequence) || key.sequence < 1) throw Error('无效的草稿标识。');
}
function validPath(name: string) {
  if (typeof name !== 'string' || !/\.(md|canvas)$/i.test(name)) throw Error('无效的草稿路径。');
  name.split('/').forEach(validateSegment);
}
function validate(input: DraftInput) {
  validKey(input);
  validPath(input.path);
  if (typeof input.baseRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.baseRevision) ||
      typeof input.content !== 'string' || typeof input.windowId !== 'string' || input.windowId.length > 150 ||
      ![input.cursor,input.anchor].every(n=>Number.isSafeInteger(n) && n >= 0 && n <= input.content.length)) {
    throw Error('草稿内容不完整。');
  }
}

// 每个编辑实例使用独立 ID。路径不可用于拼接草稿文件名，切库和延迟回执也不能跨记录清理。
export class DraftStore {
  readonly vaultId: string;
  private readonly vault: Vault;
  private readonly profile: string;
  constructor(vault: Vault, profile: string) {
    this.vault = vault;
    this.profile = profile;
    this.vaultId = createHash('sha256').update(process.platform === 'win32' ? vault.root.toLowerCase() : vault.root).digest('hex');
  }

  private async folder(create: boolean) {
    const profile = await fs.realpath(this.profile);
    let dir = profile;
    for (const name of ['drafts', this.vaultId]) {
      dir = path.join(dir,name);
      const rel = path.relative(this.vault.root,dir);
      if (!rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))) throw Error('草稿目录必须位于笔记库之外。');
      if (create) await fs.mkdir(dir,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e});
      const info = await fs.lstat(dir).catch(e=>{if(missing(e))return null;throw e});
      if (!info) return null;
      if (!info.isDirectory() || info.isSymbolicLink() || path.relative(dir,await fs.realpath(dir))) throw Error('草稿目录位置异常。');
    }
    return dir;
  }

  private async read(dir: string, id: string): Promise<StoredDraft> {
    if (!idPattern.test(id)) throw Error('无效的草稿标识。');
    const file = path.join(dir,id+'.json');
    const info = await fs.lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > maxRecord) throw Error('草稿文件异常。');
    const item: StoredDraft = JSON.parse(await fs.readFile(file,'utf8'));
    validate(item);
    if (item.vaultId!==this.vaultId || item.documentId!==id || item.version!==1 ||
        !Number.isSafeInteger(item.updatedAt) || (item.trash && (typeof item.trash.from!=='string' ||
        !under(item.path,item.trash.from) || !idPattern.test(item.trash.id)))) throw Error('草稿记录异常。');
    if(item.receipt!==undefined) {
      const r=item.receipt;
      validPath(r.target);
      if(!['copy','restore'].includes(r.action)||!['writing','written'].includes(r.phase) ||
        r.revision!==createHash('sha256').update(item.content).digest('hex'))throw Error('恢复记录异常。');
    }
    return item;
  }

  private async write(dir: string, item: StoredDraft) {
    if (Buffer.byteLength(JSON.stringify(item))>maxRecord) throw Error('草稿过大，无法缓存，请另存副本。');
    await writeLocalJSON(path.join(dir,item.documentId+'.json'),item);
  }

  async put(input: DraftInput) {
    validate(input);
    const dir = await this.folder(true);
    if (!dir) throw Error('无法建立草稿目录。');
    const { documentId,sequence,path:relative,content,baseRevision,windowId,cursor,anchor } = input;
    const old = await this.read(dir,documentId).catch(e=>{if(missing(e))return null;throw e});
    if (old && (old.trash || old.receipt || old.path!==relative || old.sequence>=sequence)) throw Error('草稿已变化，已拒绝旧写入。');
    await this.write(dir,{version:1,documentId,sequence,path:relative,content,baseRevision,windowId,cursor,anchor,
      vaultId:this.vaultId,updatedAt:Date.now()});
  }

  // 保存成功后的清理仅适用于同一实例、不晚于本次保存的草稿。
  async clear(key: DraftKey) {
    validKey(key);
    const dir = await this.folder(false);
    if (!dir) return;
    const item = await this.read(dir,key.documentId).catch(e=>{if(missing(e))return null;throw e});
    if (item && !item.receipt && !item.trash && item.sequence<=key.sequence) await fs.unlink(path.join(dir,item.documentId+'.json'));
  }

  private async entries() {
    const dir = await this.folder(false);
    const records: StoredDraft[] = [];
    let damaged = 0;
    const sizes=new Map<string,number>();
    const usage={bytes:0,count:0,latest:0};
    if (dir) for (const name of await fs.readdir(dir)) {
      if (!name.endsWith('.json')) continue;
      usage.count++;
      try {
        const stat=await fs.lstat(path.join(dir,name));
        if(stat.isFile() && !stat.isSymbolicLink()){
          usage.bytes+=stat.size;
          usage.latest=Math.max(usage.latest,stat.mtimeMs);
          sizes.set(name.slice(0,-5),stat.size);
        }
        records.push(await this.read(dir,name.slice(0,-5)));
      }
      catch { damaged++; } // 隔离单条损坏记录，不覆盖或删除它。
    }
    return { dir,records,damaged,sizes,usage };
  }

  async list(): Promise<DraftList> {
    const {records,damaged,sizes,usage} = await this.entries();
    const items: DraftInfo[] = [];
    for (const item of records) {
      const {documentId,sequence,path,updatedAt,windowId} = item;
      let state: DraftInfo['state'] = 'trash';
      if(item.receipt) {
        state = await this.matches(item) ? 'cleanup' : 'review';
      } else if (!item.trash) {
        try {
          const disk = await this.vault.read(path);
          state = !disk ? 'missing' : disk.text===item.content ? 'same' :
            disk.revision===item.baseRevision ? 'ready' : 'changed';
        } catch { state='unreadable'; }
      }
      items.push({documentId,sequence,path,updatedAt,windowId,state,bytes:sizes.get(documentId)??0,target:item.receipt?.target});
    }
    return {items:items.sort((a,b)=>b.updatedAt-a.updatedAt),damaged,usage};
  }

  private async checked(key: DraftKey) {
    validKey(key);
    const dir = await this.folder(false);
    if (!dir) throw Error('草稿已不存在。');
    const draft = await this.read(dir,key.documentId);
    if (draft.sequence!==key.sequence) throw Error('草稿已更新，请重新查看。');
    return {dir,draft};
  }

  async preview(key: DraftKey): Promise<DraftPreview> {
    const {draft} = await this.checked(key);
    try { return {draft,disk:draft.trash&&!draft.receipt?null:await this.vault.read(draft.receipt?.target??draft.path),unreadable:false}; }
    catch { return {draft,disk:null,unreadable:true}; }
  }

  private async matches(draft:StoredDraft) {
    const receipt=draft.receipt;
    if(!receipt)return false;
    const disk=await this.vault.read(receipt.target).catch(()=>null);
    return disk?.revision===receipt.revision && disk.text===draft.content;
  }

  // 先把目标和预期修订与原草稿一起持久化，程序在任意位置退出时都能找到同一份目标。
  // 写入后只允许核对目标与清理。目标被再次编辑时必须先人工比较。
  async resolve(key: DraftKey, action: DraftAction):Promise<DraftOutcome> {
    const {dir,draft} = await this.checked(key);
    const remove=()=>fs.unlink(path.join(dir,draft.documentId+'.json'));
    if(action==='discard') {
      await remove();
      return {status:'done',target:draft.path};
    }
    if(action==='reset') {
      if(!draft.receipt || await this.matches(draft))throw Error('目标已写入或记录已变化，请重新核对。');
      delete draft.receipt;
      draft.sequence++;
      await this.write(dir,draft);
      return {status:'done',target:draft.path};
    }
    if(action==='cleanup' && !draft.receipt)throw Error('没有待清理的写入记录。');
    if(!draft.receipt) {
      if(action!=='copy'&&action!=='restore')throw Error('无效的草稿操作。');
      const canvas=/\.canvas$/i.test(draft.path);
      const stem=path.posix.basename(draft.path).replace(/\.(md|canvas)$/i,'').slice(0,90);
      const name=stem+'（恢复副本 '+Date.now()+'-'+draft.documentId.slice(0,8)+'）';
      const target=action==='copy'?name+(canvas?'.canvas':'.md'):draft.path;
      if(action==='restore') {
        if(draft.trash)throw Error('原笔记已移入回收站，请另存副本。');
        await this.vault.guardInbox(target);
        if((await this.vault.read(target))?.revision!==draft.baseRevision)
          throw Error('磁盘内容已修改或移除，已保留草稿，请重新比较。');
      }
      draft.receipt={action,target,phase:'writing',revision:createHash('sha256').update(draft.content).digest('hex')};
      await this.write(dir,draft);
      try {
        if(action==='copy') {
          if(canvas)await this.vault.createCanvas(name,draft.content);
          else await this.vault.create(name,draft.content);
        } else {
          const result=await this.vault.save(target,draft.content,draft.baseRevision);
          if(!result.ok)throw Error('磁盘内容已修改或移除，已保留草稿，请重新比较。');
        }
      } catch(error) {
        // 已知失败且目标仍是写入前的版本才能撤销意图。其余情况保留记录，防止二次写入。
        const current=await this.vault.read(target).catch(()=>undefined);
        if(action==='copy'?current===null:current?.revision===draft.baseRevision) {
          delete draft.receipt;
          await this.write(dir,draft);
          throw error;
        }
        if(!await this.matches(draft))return {target,status:'review',reason:'写入结果无法确认，请先比较目标。'};
      }
      if(draft.receipt) {
        draft.receipt.phase='written';
        // 即使回执写入失败，之前写入的目标和预期修订仍然有效。
        await this.write(dir,draft).catch(()=>{});
      }
    }
    const target=draft.receipt!.target;
    if(!await this.matches(draft))return {target,status:'review',reason:'目标已变化或无法读取，请先比较。'};
    try {
      const latest=await this.checked(key);
      if(latest.draft.receipt?.target!==target || latest.draft.receipt.revision!==draft.receipt!.revision)
        throw Error('草稿记录已更新。');
      await remove();
      return {target,status:'done'};
    } catch {
      return {target,status:'cleanup',reason:'已写入，草稿待清理。重试只核对目标并清理草稿。'};
    }
  }

  // 只迁移对应文件或目录下的未恢复记录。回收后只允许另存，按同一回收 ID 恢复才重新关联。
  async relocate(from: string, to: string, trashId?: string, restoreId?: string) {
    const {dir,records} = await this.entries();
    if (!dir) return;
    for (const item of records) {
      if (restoreId) {
        if (item.trash?.id!==restoreId) continue;
        item.path=to+item.path.slice(item.trash.from.length);
        delete item.trash;
      } else {
        if (item.trash || !under(item.path,from)) continue;
        if (trashId) item.trash={id:trashId,from};
        else item.path=to+item.path.slice(from.length);
      }
      validPath(item.path);
      item.sequence++;
      await this.write(dir,item);
    }
  }
}
