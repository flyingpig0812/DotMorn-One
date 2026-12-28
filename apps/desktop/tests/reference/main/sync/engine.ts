import {promises as fs,createReadStream,createWriteStream,type Stats} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {isInboxPath} from '../../../../src/shared/contracts.ts';
import {attachmentType} from '../../../../src/shared/file-management.ts';
import type {SyncConfig,SyncRequest,Comparison,Plan,Change} from '../../../../src/shared/sync.ts';
import type {Vault} from '../vault.ts';
import type {History} from '../history.ts';
import {Baseline,atomic} from './store.ts';
import {assertFresh,strong,type Remote} from './remote.ts';
import {SyncProblem,hash,missing,scope,skipFolder,safeName,maxSize,withinLimit,textFile,validateBody,difference,
  remoteIssue,type Stamp,type Index,type RemoteEntry} from './policy.ts';

export interface Host {
  vault:Vault;history:History;
  mutate<T>(job:()=>Promise<T>):Promise<T>;
  check:(file?:string)=>void;
  progress:(message:string)=>void;
  changed:()=>void;
}
const changed=()=>new SyncProblem('文件已在预览后变化，请重新预览。');
const mark=(info:Stats)=>[info.size,info.mtimeMs,info.ctimeMs,info.ino].join('/');
async function bytes(file:string,expected:string){
  const data=await fs.readFile(file);
  if(hash(data)!==expected)throw changed();
  return data;
}
async function digest(file:string){
  const h=createHash('sha256');
  for await(const part of createReadStream(file))h.update(part);
  return h.digest('hex');
}
async function localStamp(file:string,name:string,old?:Stamp,strict=false):Promise<Stamp>{
  const info=await fs.lstat(file);
  if(!info.isFile()||info.isSymbolicLink())throw changed();
  withinLimit(name,info.size);
  const stamp=mark(info);
  if(!strict&&old?.stamp===stamp)return old;
  const data=/\.(md|base|canvas)$/i.test(name)?await fs.readFile(file):undefined;
  const managed=data?validateBody(name,data,old?.managed):false;
  const value=data?hash(data):await digest(file);
  if(mark(await fs.lstat(file))!==stamp)throw changed();
  return {hash:value,stamp,size:info.size,managed,tag:''};
}
export async function scanLocal(host:Host,cfg:SyncConfig,base:Index){
  const files:Index=new Map(),accept=scope(cfg),invalid=new Set<string>();
  const oversize=new Set<string>();let ignored=0,hashed=0;
  const walk=async(dir:string)=>{
    host.check();
    const abs=dir?await host.vault.resolve(dir):await fs.realpath(host.vault.root);
    if(!dir&&abs!==host.vault.root)throw changed();
    const entries=await fs.readdir(abs,{withFileTypes:true});
    const tasks:(()=>Promise<void>)[]=[];
    const flush=async()=>{
      const result=await Promise.allSettled(tasks.splice(0).map(fn=>fn()));
      const fail=result.find(r=>r.status==='rejected');
      if(fail)throw fail.reason;
    };
    for(const item of entries){
      const name=dir?dir+'/'+item.name:item.name;
      if(skipFolder(item.name)){ignored++;continue}
      safeName(name);
      if(item.isSymbolicLink()||!item.isDirectory()&&!item.isFile())throw new SyncProblem('笔记库含目录联接、链接或特殊文件，已停止同步。');
      if(item.isDirectory()){await walk(name);continue}
      if(!accept(name)){ignored++;continue}
      host.check();
      tasks.push(async()=>{
        if(attachmentType(name)&&(await fs.lstat(path.join(abs,item.name))).size>maxSize(name)){oversize.add(name);return}
        const old=base.get(name),v=await localStamp(path.join(abs,item.name),name,old);
        if(old!==v)hashed++;
        if(accept(name,v.managed))files.set(name,v);else invalid.add(name);
      });
      if(tasks.length===12){await flush();if(files.size%120===0)host.progress('已检查本地 '+files.size+' 项')}
    }
    await flush();
  };
  await walk('');
  return {files,ignored,hashed,invalid,oversize};
}

export class SyncRun{
  host:Host;cfg:SyncConfig;remote:Remote;base:Baseline;
  local:Index=new Map();other:Index=new Map();settled:Index=new Map();
  plan?:Plan;temps=new Map<string,string>();completed=0;
  constructor(host:Host,cfg:SyncConfig,remote:Remote,base:Baseline){
    this.host=host;this.cfg=cfg;this.remote=remote;this.base=base;
  }
  async dispose(){
    this.remote.close();
    await Promise.all([...this.temps.values()].map(f=>fs.unlink(f).catch(()=>{})));
    this.temps.clear();
  }
  // 下载至库外临时文件，校验长度、哈希和结构后才允许原子替换。
  private async incoming(name:string,entry:RemoteEntry,expected?:string){
    const tmp=path.join(this.base.dir,randomUUID()+'.part');
    this.temps.set(name,tmp);
    const stream=await this.remote.read(name,strong(entry.tag)),h=createHash('sha256');
    let size=0;
    const check=this.host.check;
    async function* verified(){
      try{
        for await(const part of stream){
          check();size+=part.length;if(size>entry.size)throw changed();
          h.update(part);yield part;
        }
      }catch(e){if(e instanceof SyncProblem)throw e;throw remoteIssue(0)}
    }
    await pipeline(verified(),createWriteStream(tmp,{flags:'wx',mode:0o600}));
    const value=h.digest('hex');
    if(size!==entry.size||expected&&expected!==value)throw changed();
    const managed=/\.(md|base|canvas)$/i.test(name)?validateBody(name,await fs.readFile(tmp),this.base.data.get(name)?.managed):false;
    return {hash:value,tag:entry.tag,stamp:'',size,managed};
  }
  private async received(name:string,entry:Stamp){
    if(!this.temps.has(name))await this.incoming(name,entry,entry.hash);
    return this.temps.get(name)!;
  }
  async preview(){
    await this.base.load();
    const base=new Map(this.base.data),accept=scope(this.cfg);
    const scan=await scanLocal(this.host,this.cfg,base);
    this.local=scan.files;
    this.host.progress('正在读取远端目录…');
    const listing=await this.remote.list();
    let ignored=scan.ignored;
    for(const [name,r] of listing){
      this.host.check();
      safeName(name);
      if(!accept(name)){ignored++;continue}
      if(scan.oversize.has(name)||attachmentType(name)&&r.size>maxSize(name)){scan.oversize.add(name);continue}
      withinLimit(name,r.size);strong(r.tag);
      const old=base.get(name);
      const item=old&&old.tag===r.tag&&old.size===r.size?old:await this.incoming(name,r);
      const local=this.local.get(name);
      if(local&&item.managed!==local.managed)throw new SyncProblem('同名收件箱的任务标记不一致，请先核对文件。');
      if(accept(name,item.managed))this.other.set(name,item);else scan.invalid.add(name);
      if(this.other.size%100===0)this.host.progress('已检查远端 '+this.other.size+' 项');
    }
    for(const n of scan.oversize){this.local.delete(n);this.other.delete(n);base.delete(n);ignored++}
    for(const n of scan.invalid){this.local.delete(n);this.other.delete(n);base.delete(n);ignored++}
    for(const n of base.keys())if(!this.other.has(n)){
      // 列表截断或服务异常不能作为删除指令。
      assertFresh(await this.remote.stat(n));
    }
    const {settled,...result}=difference(base,this.local,this.other);
    this.settled=settled;
    this.plan={...result,id:randomUUID(),first:this.base.first,oversize:[...scan.oversize],ignored};
    return this.plan;
  }
  private async requireLocal(name:string,expected?:Stamp){
    this.host.check(name);
    let actual:Stamp|undefined;
    try{actual=await localStamp(await this.host.vault.resolve(name),name,expected,true)}
    catch(e){if(!missing(e))throw e}
    if(actual?.hash!==expected?.hash)throw changed();
    return actual;
  }
  async compare(name:string):Promise<Comparison>{
    if(!this.plan?.changes.some(item=>item.path===name))throw changed();
    const l=this.local.get(name),r=this.other.get(name);
    const text=textFile(name)&&Math.max(l?.size??0,r?.size??0)<=4*1024**2;
    const image=attachmentType(name)==='image'&&Math.max(l?.size??0,r?.size??0)<=12*1024**2;
    if(!text&&!image)return {text,image};
    const render=async(file:string,entry:Stamp)=>{
      const raw=await bytes(file,entry.hash);
      return text?new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw):
        'data:image/'+path.extname(name).slice(1).replace(/^jpg$/i,'jpeg')+';base64,'+raw.toString('base64');
    };
    return {text,image,local:l&&await render(await this.host.vault.resolve(name),l),
      remote:r&&await render(await this.received(name,r),r),base:text?await this.base.previous(name):undefined};
  }
  private async directory(name:string){
    const vault=this.host.vault;
    let partial='';
    for(const segment of safeName(name).split('/').slice(0,-1)){
      partial=partial?partial+'/'+segment:segment;
      try{await fs.mkdir(await vault.resolve(partial,true))}catch(e){if((e as any).code!=='EEXIST')throw e}
      if(!(await fs.lstat(await vault.resolve(partial))).isDirectory())throw changed();
    }
    return vault.resolve(name,true);
  }
  private async replace(name:string,old:Stamp|undefined,source?:string,expected?:Stamp){
    return this.host.mutate(async()=>{
      await this.requireLocal(name,old);
      const dest=await this.directory(name);
      if(old)await this.host.history.capture('同步前 · 本地版本',[name]);
      const temp=path.join(path.dirname(dest),'.dotmorn-one-'+randomUUID()+'.tmp');
      try{
        if(source&&expected){
          await fs.copyFile(source,temp,fs.constants.COPYFILE_EXCL);
          if(await digest(temp)!==expected.hash)throw changed();
          const fp=await fs.open(temp,'r+');try{await fp.sync()}finally{await fp.close()}
        }
        if(this.other.has(name)||this.local.has(name))assertFresh(await this.remote.stat(name),this.other.get(name));
        await this.requireLocal(name,old);
        if(await this.host.vault.resolve(name,true)!==dest)throw changed();
        this.host.check(name);
        if(!source){if(old)await fs.unlink(dest)}
        else if(old)await fs.rename(temp,dest);
        else await fs.link(temp,dest);
        this.host.changed();
        return source?await localStamp(dest,name,expected,true):undefined;
      }finally{await fs.unlink(temp).catch(()=>{})}
    });
  }
  private async upload(name:string,source:string,l:Stamp,r?:Stamp){
    const snapshot=path.join(this.base.dir,randomUUID()+'.upload');
    try{
      await fs.copyFile(source,snapshot,fs.constants.COPYFILE_EXCL);
      if(await digest(snapshot)!==l.hash)throw changed();
      this.host.check(name);
      const tag=await this.remote.write(name,snapshot,l.size,r?.tag);
      assertFresh(await this.remote.stat(name),{size:l.size,tag});
      return {...l,tag};
    }finally{await fs.unlink(snapshot).catch(()=>{})}
  }
  private async record(name:string,value?:Stamp){
    if(value&&textFile(name)&&value.size<=4*1024**2){
      await this.base.remember(await fs.readFile(await this.host.vault.resolve(name)),value.hash);
    }
    await this.base.checkpoint(name,value);
  }
  private async keepCopy(name:string,entry:Stamp){
    const ext=path.extname(name),copy=safeName(name.slice(0,-ext.length)+' (远端副本 '+entry.hash.slice(0,10)+')'+ext);
    if(isInboxPath(name)&&entry.managed)throw new SyncProblem('独立任务请手动合并，避免收件箱重复。');
    if(!scope(this.cfg)(copy,false))throw new SyncProblem('副本路径被排除，请手动合并。');
    let l=this.local.get(copy),r=this.other.get(copy);
    if(l&&l.hash!==entry.hash||r&&r.hash!==entry.hash)throw new SyncProblem('冲突副本已存在且内容不同，请重新预览。');
    await this.requireLocal(copy,l);
    assertFresh(await this.remote.stat(copy),r);
    if(!l)l=await this.replace(copy,undefined,await this.received(name,entry),entry);
    if(!l)throw changed();
    if(!r)r=await this.upload(copy,await this.host.vault.resolve(copy),l);
    await this.record(copy,{...l,tag:r.tag});
  }
  private async perform(item:Change,req:SyncRequest){
    const name=item.path,l=this.local.get(name),r=this.other.get(name);
    const choice=item.kind==='conflict'?req.decisions?.[name]?.choice:
      item.kind==='upload'||item.kind==='removeRemote'?'local':'remote';
    await this.requireLocal(name,l);
    assertFresh(await this.remote.stat(name),r);
    if(choice==='remote'){
      const source=r&&await this.received(name,r);
      assertFresh(await this.remote.stat(name),r);
      const local=await this.replace(name,l,source,r);
      await this.record(name,local&&r?{...local,tag:r.tag}:undefined);
    }else{
      if(r)await this.host.history.captureIncoming(name,await bytes(await this.received(name,r),r.hash));
      if(choice==='both'&&r)await this.keepCopy(name,r);
      if(choice==='merge'){
        const text=req.decisions?.[name]?.text;
        if(!textFile(name)||typeof text!=='string')throw changed();
        const data=Buffer.from(text),managed=validateBody(name,data,l?.managed||r?.managed);
        const tmp=path.join(this.base.dir,randomUUID()+'.merge');
        try{
          await atomic(tmp,data);
          const merged={hash:hash(data),managed,size:data.length,tag:'',stamp:''};
          assertFresh(await this.remote.stat(name),r);
          const local=await this.replace(name,l,tmp,merged);
          if(!local)throw changed();
          await this.record(name,await this.upload(name,tmp,local,r));
        }finally{await fs.unlink(tmp).catch(()=>{})}
      }else if(l){
        await this.requireLocal(name,l);
        await this.record(name,await this.upload(name,await this.host.vault.resolve(name),l,r));
      }else if(r){
        await this.requireLocal(name);this.host.check(name);
        await this.remote.remove(name,r.tag);
        assertFresh(await this.remote.stat(name));await this.record(name);
      }
    }
    this.completed++;
  }
  async apply(req:SyncRequest){
    const plan=this.plan;
    if(!plan||req.id!==plan.id)throw changed();
    if(!this.base.first&&!plan.changes.length&&!plan.danger&&this.base.data.size===this.settled.size&&
      [...this.settled].every(([name,v])=>{
        const b=this.base.data.get(name);
        return b?.hash===v.hash&&b.tag===v.tag&&b.stamp===v.stamp;
      }))return;
    let deletions=plan.deletes;
    const willDelete=new Set<string>();
    for(const item of plan.changes){
      this.host.check(item.path);
      if(item.kind==='removeLocal'||item.kind==='removeRemote')willDelete.add(item.path);
      if(item.kind!=='conflict')continue;
      const choice=req.decisions?.[item.path]?.choice;
      if(!choice||!['local','remote','both','merge'].includes(choice)||choice==='both'&&(!item.local||!item.remote||isInboxPath(item.path)))throw new SyncProblem('请逐项处理冲突。');
      if((choice==='local'&&!item.local)||(choice==='remote'&&!item.remote)){deletions++;willDelete.add(item.path)}
      if(choice==='merge'){
        const value=req.decisions?.[item.path]?.text;
        if(!textFile(item.path)||typeof value!=='string')throw changed();
        validateBody(item.path,Buffer.from(value),this.local.get(item.path)?.managed||this.other.get(item.path)?.managed);
      }
    }
    if(deletions&&!req.approveDeletes)throw new SyncProblem('尚未确认删除，已保留两端文件。');
    if((plan.danger||deletions>=10||deletions>0&&deletions*10>=this.base.data.size)&&!req.approveRisk)throw new SyncProblem('高风险变更需要再次确认。');
    for(const [name,value] of this.settled){
      if(this.base.data.get(name)?.hash!==value.hash&&textFile(name)&&value.size<=4*1024**2)
        await this.base.remember(await fs.readFile(await this.host.vault.resolve(name)),value.hash);
      this.base.data.set(name,value);
    }
    for(const name of this.base.data.keys())if(!plan.oversize?.includes(name)&&!this.local.has(name)&&!this.other.has(name))this.base.data.delete(name);
    await this.base.save();
    const queue=[...plan.changes].sort((a,b)=>Number(willDelete.has(a.path))-Number(willDelete.has(b.path)));
    for(const item of queue){
      this.host.progress('正在同步 '+(this.completed+1)+' / '+queue.length);
      await this.perform(item,req);
    }
    await this.base.save();await this.base.prune();
  }
}
