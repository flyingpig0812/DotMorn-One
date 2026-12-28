import {digestFile} from './attachment-import.ts';
import {createHash,randomUUID} from 'node:crypto';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {type Vault, validateSegment} from './vault.ts';
import {attachmentType} from '../../../src/shared/file-management.ts';
import {isInboxFile,isInboxPath} from '../../../src/shared/contracts.ts';
import {retentionOptions} from '../../../src/shared/history.ts';
import type {BackupPrefs,BackupInfo,BackupAction,BackupResult,Compare,Snapshot,VersionFile} from '../../../src/shared/history.ts';

const digest=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const textual=(p:string)=>/\.(md|base|canvas)$/i.test(p);
const missing=(e:unknown)=>(e as NodeJS.ErrnoException)?.code==='ENOENT';
const within=(parent:string,file:string)=>{
  const r=path.relative(parent,file);
  return !path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep)
};
async function atomic(file:string,value:string|Buffer){
  const tmp=path.join(path.dirname(file),'.mynode-'+randomUUID()+'.tmp');
  try{
    await fs.writeFile(tmp,value,{flag:'wx',flush:true});
    await fs.rename(tmp,file);
  }finally{await fs.unlink(tmp).catch(()=>{})}
}
async function bytes(file:string){
  try{
    const a=await fs.lstat(file);
    if(!a.isFile()||a.isSymbolicLink())throw Error('仅支持普通文件。');
    const data=await fs.readFile(file),b=await fs.lstat(file);
    if(a.size!==data.length||b.mtimeMs!==a.mtimeMs||a.ino!==b.ino||b.size!==a.size)throw Error('读取期间文件已变化。');
    return data;
  }catch(e){if(missing(e))return null;throw e}
}
export class History {
  local:string;
  key:string;
  prefs:BackupPrefs={retention:30,directory:'',auto:false,days:1,last:0,failure:''};
  vault:Vault;
  constructor(vault:Vault,profile:string){
    this.vault=vault;
    this.key=digest(process.platform==='win32'?vault.root.toLowerCase():vault.root);
    this.local=path.join(profile,'local-history',this.key);
  }
  private allowed(place:string){
    if(!path.isAbsolute(place)||within(this.vault.root,place))throw Error('历史和备份目录必须位于笔记库外。');
  }
  async init(){
    this.allowed(this.local);
    try{
      const parsed=JSON.parse(await fs.readFile(path.join(this.local,'settings.json'),'utf8'));
      if(parsed.directory)this.allowed(parsed.directory);
      this.prefs={...this.prefs,...parsed,retention:retentionOptions.includes(parsed.retention)?parsed.retention:30};
    }catch(e){if(!missing(e))this.prefs.failure='本机备份设置无法读取。'}
    this.vault.snapshot=async(reason,files)=>{await this.capture(reason,files)};
    return this;
  }
  private async directory(external=false,create=true){
    const dest=external?this.prefs.directory:path.dirname(this.local);
    if(!dest)throw Error('请先选择库外的备份目录。');
    this.allowed(dest);
    if(!external && create)await fs.mkdir(dest,{recursive:true});
    const canonical=await fs.realpath(dest);
    this.allowed(canonical);
    if(external&&canonical!==dest)throw Error('备份目录已变更。');
    const folder=path.join(canonical,external?'MyNode-'+this.key:this.key);
    if(create)await fs.mkdir(folder,{recursive:true});
    if((await fs.lstat(folder)).isSymbolicLink()||await fs.realpath(folder)!==folder)throw Error('备份目录不能是链接。');
    return folder;
  }
  private async persist(){
    await atomic(path.join(await this.directory(),'settings.json'),JSON.stringify(this.prefs));
  }
  async choose(dir:string){
    const root=await fs.realpath(dir);
    this.allowed(root);
    if(!((await fs.stat(root)).isDirectory()))throw Error('请选择已有目录。');
    if(root!==this.prefs.directory)this.prefs={...this.prefs,directory:root,last:0,failure:''};
    await this.persist();
  }
  async capture(reason:string,paths?:string[],external=false,checkpoint?:(count:number,file:string)=>Promise<void>){
    const store=await this.directory(external),files:VersionFile[]=[],excluded:string[]=[],seen=new Set<string>();
    const scope=paths===undefined;
    const stamps=new Map<string,string>();
    const take=async(relative:string)=>{
      if(checkpoint)await checkpoint(files.length,relative);
      if(seen.has(relative))return;
      seen.add(relative);
      const file=relative?await this.vault.resolve(relative):this.vault.root;
      const info=await fs.lstat(file);
      stamps.set(file,[info.size,info.mtimeMs,info.ino].join());
      if(info.isDirectory()){
        for(const child of await fs.readdir(file,{withFileTypes:true})){
          const name=(relative?relative+'/':'')+child.name;
          if(child.isSymbolicLink()||child.name.startsWith('.')||(!child.isFile()&&!child.isDirectory())||
              (child.isFile()&&scope&&!textual(name)&&!attachmentType(name))){excluded.push(name);continue}
          await take(name);
        }
        return;
      }
      if(!info.isFile())throw Error('无法备份 '+relative);
      if(attachmentType(relative)&&info.size>12*1024**2){
        const hash=await digestFile(file),blob=path.join(store,hash+'.blob');
        const tmp=path.join(store,'.asset-'+randomUUID());
        try{
          await fs.copyFile(file,tmp,1);
          if(await digestFile(tmp)!==hash)throw Error('备份期间附件已变化');
          await fs.copyFile(tmp,blob,1).catch(e=>{if(e.code!=='EEXIST')throw e});
          if(await digestFile(blob)!==hash)throw Error('备份内容损坏');
        }finally{await fs.unlink(tmp).catch(()=>{})}
        files.push({path:relative,hash,bytes:info.size});return;
      }
      const raw=await bytes(file);
      if(!raw)throw Error('源文件已变化 '+relative);
      const hash=digest(raw),blob=path.join(store,hash+'.blob');
      const existing=await bytes(blob);
      if(!existing)await atomic(blob,raw);
      else if(digest(existing)!==hash)throw Error('历史内容损坏，请另选备份目录。');
      files.push({path:relative,hash,bytes:raw.length});
    };
    if(!paths)await take('');
    else for(const item of paths)await take(item);
    for(const [file,stamp] of stamps){
      if(checkpoint)await checkpoint(files.length,"");
      const info=await fs.lstat(file);
      if([info.size,info.mtimeMs,info.ino].join()!==stamp)throw Error('快照期间文件发生变化，请重试。');
    }
    const time=Date.now(),id=(external?'b':'h')+time+'-'+randomUUID();
    const record:Snapshot={id,time,reason,files,excluded};
    await atomic(path.join(store,id+'.json'),JSON.stringify(record));
    return record;
  }
  // 保留即将被替换的远端版本，与本地快照共用校验和恢复入口。
  async captureIncoming(relative:string,raw:Buffer){
    relative.split('/').forEach(validateSegment);
    const store=await this.directory(),hash=digest(raw),blob=path.join(store,hash+'.blob');
    const old=await bytes(blob);
    if(!old)await atomic(blob,raw);
    else if(digest(old)!==hash)throw Error('历史内容损坏，已停止覆盖。');
    const time=Date.now(),id='h'+time+'-'+randomUUID();
    const record:Snapshot={id,time,reason:'同步前 · 远端版本',files:[{path:relative,hash,bytes:raw.length}],excluded:[]};
    await atomic(path.join(store,id+'.json'),JSON.stringify(record));
  }
  async automatic(checkpoint?:(count:number,file:string)=>Promise<void>){
    const {auto,last,days}=this.prefs;
    const day=(ms:number)=>{const d=new Date(ms);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())};
    if(auto&&day(Date.now())-day(last)>=days*86400000)await this.backup(checkpoint);
  }
  async backup(checkpoint?:(count:number,file:string)=>Promise<void>){
    try{
      const entry=await this.capture('完整备份',undefined,true,checkpoint);
      this.prefs.last=entry.time;this.prefs.failure='';
    }catch(e){this.prefs.failure=String(e);throw e}
    finally{await this.persist()}
  }
  private async manifest(id:string){
    if(!/^[hb]\d{13}-[a-f0-9-]{36}$/.test(id))throw Error('快照标识无效。');
    const folder=await this.directory(id.startsWith('b'),false);
    const raw=await bytes(path.join(folder,id+'.json'));
    if(!raw)throw Error('未找到历史记录。');
    const record:Snapshot=JSON.parse(raw.toString('utf8'));
    if(record.id!==id||!Array.isArray(record.files)||!record.files.every(f=>/^[a-f0-9]{64}$/.test(f.hash)&&typeof f.path==='string'))throw Error('快照清单无效。');
    return record;
  }
  async info(retention=this.prefs.retention):Promise<BackupInfo>{
    const list:Snapshot[]=[],expired:string[]=[];
    let usage=0,reclaim=0,offline='';
    for(const external of this.prefs.directory?[false,true]:[false]){
      try{
        const dir=await this.directory(external,false),all=new Map<string,number>(),keep=new Set<string>();
        const records:Snapshot[]=[];
        for(const name of await fs.readdir(dir)){
          if(!/^[hb]\d{13}-[a-f0-9-]{36}\.json$/.test(name))continue;
          const item=await this.manifest(name.slice(0,-5));
          records.push(item);
        }
        // 按实际清单保留最新完整备份，即使上次写设置时中断，也不把它列为到期项。
        const latest=records.reduce((max,r)=>Math.max(max,r.time),0);
        for(const item of records){
          list.push(item);
          const old=retention>0 && item.time<Date.now()-retention*86400000 &&
            (!external || (item.time!==latest && item.time!==this.prefs.last));
          if(old)expired.push(item.id);
          for(const f of item.files){all.set(f.hash,f.bytes);if(!old)keep.add(f.hash)}
        }
        for(const [hash,size] of all){usage+=size;if(!keep.has(hash))reclaim+=size}
      }catch(e){if(!missing(e)||external&&this.prefs.last)offline=String(e)}
    }
    return {...this.prefs,retention,offline,list:list.sort((a,b)=>b.time-a.time),usage,expired,reclaim};
  }
  private async pathFor(file:string,create=false){
    const parts=file.split('/');parts.forEach(validateSegment);
    for(let i=1;i<parts.length;i++){
      const parent=await this.vault.resolve(parts.slice(0,i).join('/'),true);
      if(create)await fs.mkdir(parent).catch(e=>{if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e});
    }
    return this.vault.resolve(file,true);
  }
  private async load(folder:string,f:VersionFile){
    const data=await bytes(path.join(folder,f.hash+'.blob'));
    if(!data||digest(data)!==f.hash)throw Error('历史内容缺失或校验失败 '+f.path);
    return data;
  }
  private async current(file:string){
    try{return await bytes(await this.pathFor(file))}catch(e){if(missing(e))return null;throw e}
  }
  async action(input:BackupAction):Promise<BackupResult>{
    let comparison:Compare[]|undefined,restored:string[]|undefined;
    if(input.kind==='preview-retention'||input.kind==='retention') {
      if(!retentionOptions.includes(input.days))throw Error('不支持的历史保留期限。');
      if(input.kind==='preview-retention')return {info:await this.info(input.days)};
      const previous=this.prefs;
      this.prefs={...previous,retention:input.days};
      try{await this.persist();}catch(error){this.prefs=previous;throw error;}
      return {info:await this.info()};
    }
    if(input.kind==='preferences'){
      if(input.auto&&!this.prefs.directory)throw Error('请先选择备份目录。');
      this.prefs.auto=input.auto===true;this.prefs.days=[1,3,7].includes(input.days)?input.days:1;
      await this.persist();await this.automatic();
    }else if(input.kind==='backup')await this.backup();
    else if(input.kind==='clear'){
      const state=await this.info();
      if(state.offline || state.expired.slice().sort().join()!==input.ids?.slice().sort().join())throw Error('清单变化或不可读，请刷新。');
      for(const item of state.list.filter(r=>state.expired.includes(r.id))){
        const dir=await this.directory(item.id[0]==='b',false);
        await fs.unlink(path.join(dir,item.id+'.json'));
        const retained=new Set(state.list.filter(r=>r.id[0]===item.id[0]&&!state.expired.includes(r.id)).flatMap(r=>r.files.map(f=>f.hash)));
        for(const f of item.files)if(!retained.has(f.hash))await fs.unlink(path.join(dir,f.hash+'.blob')).catch(e=>{if(!missing(e))throw e});
      }
    }else if('id' in input){
      const record=await this.manifest(input.id),folder=await this.directory(input.id.startsWith('b'),false);
      const targets=record.files.filter(f=>input.paths.includes(f.path));
      if(!targets.length||targets.length!==input.paths.length)throw Error('请选择快照内的文件。');
      const changes:Compare[]=[];
      for(const f of targets){
        const old=await this.current(f.path),data=await this.load(folder,f),revision=old?digest(old):null;
        if(input.kind!=='compare' && input.check?.[f.path]!==revision)throw Error('文件已变化，请重新比较 '+f.path);
        const show=targets.length===1&&textual(f.path);
        changes.push({path:f.path,revision,changed:revision!==f.hash,bytes:data.length,
          before:show&&old?old.toString('utf8'):null,after:show?data.toString('utf8'):null});
      }
      if(input.kind==='compare')comparison=changes;
      else{
        const affected=changes.filter(c=>c.revision&&c.changed).map(c=>c.path);
        if(input.kind==='restore'&&affected.length)await this.capture('原位恢复前',affected);
        restored=[];
        for(const f of targets){
          const data=await this.load(folder,f);
          if(input.kind==='copy'){
            const ext=path.extname(f.path),stem=f.path.slice(0,-ext.length);
            for(let i=1;i<=10000;i++){
              const name=stem+'（恢复'+(i===1?'':i)+'）'+ext;
              try{await fs.writeFile(await this.pathFor(name,true),data,{flag:'wx',flush:true});restored.push(name);break}
              catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST'||i===10000)throw e}
            }
          }else{
            const file=await this.pathFor(f.path,true),old=await bytes(file);
            if((old?digest(old):null)!==input.check?.[f.path])throw Error('恢复已中止，文件变化 '+f.path+'。已恢复 '+restored.join('、'));
            if(isInboxPath(f.path)&&old&&isInboxFile(f.path,old.toString())!==isInboxFile(f.path,data.toString()))throw Error('托管收件箱与普通文件不可互相覆盖。');
            if(!old)await fs.writeFile(file,data,{flag:'wx',flush:true});else if(digest(old)!==f.hash)await atomic(file,data);
            restored.push(f.path);
          }
        }
      }
    }
    return {info:await this.info(),comparison,restored};
  }
}
