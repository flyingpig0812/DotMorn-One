import type { Note } from './contracts.ts';

export const intervals = [1, 3, 5, 10, 30] as const;
export type SaveSettings = {
  automatic: boolean;
  seconds: typeof intervals[number];
  protect: boolean;
  prompt: boolean;
  showStatus: boolean;
};
export const defaultSaves: SaveSettings = { automatic:true, seconds:3, protect:true, prompt:true, showStatus:true };

export function validSettings(value: unknown): value is SaveSettings {
  const s = value as SaveSettings;
  return !!s && intervals.includes(s.seconds) &&
    [s.automatic,s.protect,s.prompt,s.showStatus].every(v => typeof v === 'boolean');
}

export type DraftKey = { documentId: string; sequence: number };
export type DraftInput = DraftKey & {
  path: string; windowId: string; content: string; baseRevision: string;
  cursor: number; anchor: number;
};
export type StoredDraft = DraftInput & {
  version: 1; vaultId: string; updatedAt: number;
  trash?: { id: string; from: string };
  receipt?: DraftReceipt;
};
export type DraftInfo = DraftKey & {
  path: string; updatedAt: number; windowId: string;
  state: 'ready' | 'changed' | 'missing' | 'trash' | 'same' | 'unreadable' | 'cleanup' | 'review';
  bytes:number; target?:string;
};
export type DraftList = { items: DraftInfo[]; damaged: number; notice?: string; usage?:{bytes:number; count:number; latest:number} };
export type DraftPreview = { draft: StoredDraft; disk: Note | null; unreadable: boolean };
export type DraftAction = 'copy' | 'restore' | 'discard' | 'cleanup' | 'reset';
export type DraftReceipt = {
  target:string; revision:string; action:'copy'|'restore'; phase:'writing'|'written';
};
export type DraftOutcome = { target:string; status:'done'|'cleanup'|'review'; reason?:string };
export type DraftRow = DraftOutcome & { id:string; path:string } | {
  id:string; path:string; target:string; status:'failed'|'skipped'; reason:string;
};
export type DraftStep = (item:DraftInfo)=>Promise<DraftOutcome>;
export function saveReason(error:unknown) {
  const detail=String(error).replace(/^Error: (Error invoking remote method .*?: Error: )?/,'');
  if(/ENOSPC|EDQUOT/.test(detail))return '磁盘空间或配额不足，请释放空间后重试。';
  if(/只读|EROFS/.test(detail))return '文件为只读，无法保存。请检查文件属性或另存副本。';
  if(/EBUSY|ETXTBSY/.test(detail))return '文件被占用，请关闭占用它的程序后重试。';
  if(/EACCES|EPERM/.test(detail))return '没有写入权限或文件被占用，请检查权限后重试。';
  return detail;
}

// 先后处理并保留整批明细，清理受阻也暂停，后续只能由用户再次选择。
export async function recoverBatch(items:DraftInfo[], step:DraftStep):Promise<DraftRow[]> {
  const rows:DraftRow[]=[];
  for(const item of items) {
    const base={id:item.documentId,path:item.path,target:item.target??item.path};
    if(rows.length && rows.at(-1)?.status!=='done'){
      rows.push({...base,status:'skipped',reason:'前一项未完成，本次未写入。'});
      continue;
    }
    try {rows.push({...base,...await step(item)});}
    catch(error){rows.push({...base,status:'failed',reason:saveReason(error)});}
  }
  return rows;
}
export interface DraftApi {
  onSystemResume(callback:()=>void):()=>void;
  saveInfo(root:string, file:string):Promise<{modified:number;backup:number;backupError:string;git:string}>;
  getSaveSettings(): Promise<SaveSettings>;
  setSaveSettings(settings: SaveSettings): Promise<void>;
  writeDraft(root: string, draft: DraftInput): Promise<void>;
  clearDraft(root: string, key: DraftKey): Promise<void>;
  listDrafts(root: string): Promise<DraftList>;
  readDraft(root: string, key: DraftKey): Promise<DraftPreview>;
  resolveDraft(root: string, key: DraftKey, action: DraftAction): Promise<DraftOutcome>;
}
