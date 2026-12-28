import {createHash,randomUUID} from 'node:crypto';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {extractTasks} from '../../../../src/shared/markdown-knowledge.ts';
import {isInboxFile,type TaskItem} from '../../../../src/shared/contracts.ts';
import {isTemplate} from '../../../../src/shared/knowledge.ts';
import type {Vault} from '../vault.ts';

export type Fact=Pick<TaskItem,'text'|'offset'|'completed'|'dueDate'|'priority'|'project'|'completedDate'|'externalId'> & {repeat:boolean};
export type Change={id:string;file:string;time:number;day:string;zone:number;revision:string;inbox:boolean;before:Fact[];after:Fact[];to?:string};
export function fact(t:ReturnType<typeof extractTasks>[number]):Fact{
  return {text:t.text,offset:t.offset,completed:t.completed,dueDate:t.dueDate,priority:t.priority,project:t.project,
    completedDate:t.completedDate,externalId:t.externalId,repeat:!!t.recurrence};
}
export function statsPath(profile:string,root:string){
  return path.join(profile,'statistics',createHash('sha256').update(process.platform==='win32'?root.toLowerCase():root).digest('hex'));
}
export async function ensureFolder(dir:string){
  for(const folder of [path.dirname(dir),dir]){
    await fs.mkdir(folder,{recursive:true,mode:0o700});
    const info=await fs.lstat(folder);
    if(!info.isDirectory()||info.isSymbolicLink())throw Error('统计目录无效');
  }
}
export function changeFor(file:string,previous:string,text:string,now=new Date()):Change{
  return {id:randomUUID(),file,time:now.getTime(),day:now.toLocaleDateString('sv-SE'),zone:now.getTimezoneOffset(),
    revision:createHash('sha256').update(text).digest('hex'),inbox:isInboxFile(file,text),
    before:extractTasks(previous).map(fact),after:extractTasks(text).map(fact)};
}
// Only persist task fields. A pending write is never counted unless the Markdown revision matches.
export function attachStatistics(v:Vault,profile:string,notify?:()=>void){
  const dir=statsPath(profile,v.root);
  let last=0;
  async function stage(change:Change){
    await ensureFolder(dir);
    const name=path.join(dir,Math.max(Date.now(),last+1)+'-'+change.id);
    last=Number(path.basename(name).split('-')[0]);
    await fs.writeFile(name+'.tmp',JSON.stringify(change),{flag:'wx',mode:0o600});
    await fs.rename(name+'.tmp',name+'.pending');
    return async(ok:boolean)=>{
      if(ok){await fs.rename(name+'.pending',name+'.ready');notify?.()}
      else await fs.unlink(name+'.pending');
    };
  }
  v.statistics=async(file,old,text)=>{
    if(!/\.md$/i.test(file)||isTemplate(file)||v.exclude?.(file,true)||old===text||!(/\[[xX]\]/.test(old)||/\[[xX]\]/.test(text)))return;
    const change=changeFor(file,old,text);
    if(!change.before.length&&!change.after.length)return;
    if(JSON.stringify(change.before)===JSON.stringify(change.after))return;
    return stage(change);
  };
  v.statisticsMove=async(file,to)=>{
    const commit=await stage({...changeFor(file,'',''),to});await commit(true);
  };
}
