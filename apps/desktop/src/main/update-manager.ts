import {promises as fs} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {initial,preferences,due,compare,filename,type Status,type Command,type Preferences,type Kind,type RecordRow} from '../shared/update.ts';
import {authenticate,discover,transfer} from './update-download.ts';
import {verifyArtifact} from './updates.ts';

export class Updates {
  state:Status;
  folder:string;
  key:string;
  emit:(s:Status)=>void;
  send:typeof fetch;
  private writes=Promise.resolve();
  private operation?:AbortController;
  private timer?:ReturnType<typeof setInterval>;
  private trigger?:ReturnType<typeof setTimeout>;
  private automatic=false;
  private stopAs:'pause'|'cancel'='pause';
  private snapshot?:{raw:string;sig:string;version:string};
  constructor(profile:string,current:string,kind:Kind,key:string,emit:(s:Status)=>void,send=fetch){
    this.folder=path.join(profile,'updates');this.key=key;this.emit=emit;this.send=send;
    this.state={kind,current,prefs:{...initial},stage:'idle',message:'尚未检查更新',checked:0,downloaded:0,bytes:0,speed:0,ignored:'',remind:0,prompt:0,history:[]};
  }
  private set(patch:Partial<Status>){
    Object.assign(this.state,patch);
    this.emit({...this.state});
  }
  private persist(){
    const {prefs,checked,downloaded,ignored,remind,stage,history,current}=this.state;
    const text=JSON.stringify({prefs,checked,downloaded,ignored,remind,stage,history,current,snapshot:this.snapshot});
    const run=this.writes.then(async()=>{
      const file=path.join(this.folder,'state.json'),tmp=file+'.'+randomUUID();
      await fs.writeFile(tmp,text,{flag:'wx',flush:true});await fs.rename(tmp,file);
    });
    this.writes=run.catch(()=>{});return run;
  }
  get file(){
    const {version}=this.state.release!;
    return path.join(this.folder,'downloads',version,filename(version,this.state.kind));
  }
  private async directory(dir:string){
    await fs.mkdir(dir,{recursive:true});
    if((await fs.lstat(dir)).isSymbolicLink()||path.relative(await fs.realpath(path.dirname(dir)),await fs.realpath(dir))!==path.basename(dir))throw Error('更新目录异常');
  }
  async verify(file=this.file){
    const snap=this.snapshot!;
    const release=authenticate(Buffer.from(snap.raw,'base64'),Buffer.from(snap.sig,'base64'),this.key,this.state.current,this.state.kind,this.state.prefs.channel,snap.version);
    const info=await fs.lstat(file);
    if(info.isSymbolicLink()||info.nlink!==1||info.size!==release.asset.size||!await verifyArtifact(file,release.asset.sha256))throw Error('安装包校验失败，请重新下载');
    return release;
  }
  private history(error:string,to:string,from=this.state.current){
    const {checked,downloaded,prefs}=this.state;
    const row:RecordRow={from,to,checked,downloaded,time:Date.now(),mode:prefs.mode,error};
    this.set({history:[row,...this.state.history].slice(0,50)});
  }
  async init(){
    await this.directory(this.folder);
    const file=path.join(this.folder,'state.json');
    const saved=await fs.readFile(file,'utf8').then(JSON.parse).catch((e)=>e.code==='ENOENT'?{}:{prefs:{mode:'manual'}});
    const s=this.state;
    s.prefs=preferences(saved?.prefs??{});
    s.history=Array.isArray(saved?.history)?saved.history.filter((v:any)=>v&&typeof v.to==='string'&&typeof v.from==='string'&&typeof v.error==='string').slice(0,50):[];
    s.checked=Number(saved?.checked)||0;s.ignored=String(saved?.ignored||'');s.remind=Number(saved?.remind)||0;
    const snap=saved?.snapshot;
    if(!snap)return;
    if(saved.stage==='installing'&&s.current===snap.version){
      s.downloaded=Number(saved.downloaded)||0;
      this.history('',s.current,saved.current);
      await this.cleanup(snap,saved.current).catch(()=>{});
      this.set({stage:'completed',message:'已成功更新至 v'+s.current,prompt:Date.now()});
      await this.persist();return;
    }
    try{
      if(compare(snap.version,s.current)<=0)return;
      s.release=authenticate(Buffer.from(snap.raw,'base64'),Buffer.from(snap.sig,'base64'),this.key,s.current,s.kind,s.prefs.channel,snap.version);
      this.snapshot=snap;
      await this.directory(path.join(this.folder,'downloads'));
      await this.directory(path.dirname(this.file));
      if(['ready','deferred','installing','preparing'].includes(saved.stage)){
        await this.verify();
        s.downloaded=Number(saved.downloaded)||0;
        if(saved.stage==='installing'){
          this.history('升级未完成，请核对程序目录',snap.version);
          this.set({stage:'deferred',message:'上次升级未完成，请检查安装目录后重试'});await this.persist();
        }else this.set({stage:'ready',message:'更新已准备就绪',prompt:Date.now()});
      }else{
        const bytes=(await fs.stat(this.file+'.part').catch(()=>null))?.size||0;
        this.set({stage:bytes?'paused':'available',message:bytes?'下载已暂停':'发现新版本',bytes});
      }
    }catch{this.set({stage:'failed',message:'更新缓存失效，请重新检查'})}
  }
  private async cleanup(snap:{version:string;raw:string;sig:string},from:string){
    const release=authenticate(Buffer.from(snap.raw,'base64'),Buffer.from(snap.sig,'base64'),this.key,from,this.state.kind,'preview',snap.version);
    const downloads=path.join(this.folder,'downloads'),dir=path.join(downloads,snap.version);
    await this.directory(downloads);await this.directory(dir);
    const file=path.join(dir,release.asset.name);
    if(await verifyArtifact(file,release.asset.sha256))await fs.unlink(file);
  }
  start(){
    if(this.state.kind==='dev'||this.state.kind==='unknown')return;
    const tick=(launch:boolean)=>{
      const s=this.state;
      if(this.operation||s.remind>Date.now()||!due(s.prefs,s.checked,Date.now(),launch)||!['idle','available','latest','failed','deferred'].includes(s.stage))return;
      void this.command('check',undefined,true).catch(()=>{});
    };
    this.trigger=setTimeout(()=>tick(true),15000);
    this.timer=setInterval(()=>tick(false),30*60*1000);
  }
  close(){
    clearInterval(this.timer);clearTimeout(this.trigger);
    this.operation?.abort();
    return this.writes;
  }
  async command(cmd:Command,p?:Partial<Preferences>,auto=false){
    const s=this.state;
    if(cmd==='status')return s;
    if(auto&&s.prefs.mode==='manual')return s;
    if(['preparing','installing'].includes(s.stage))return s;
    if(cmd==='configure'&&p){
      const prefs=preferences({...s.prefs,...p});
      if(prefs.channel!==s.prefs.channel){
        if(this.operation)throw Error('请先暂停当前操作');
        this.snapshot=undefined;
        this.set({stage:'idle',message:'请重新检查更新',release:undefined,bytes:0,checked:0,prompt:0});
      }
      if(this.automatic&&prefs.mode==='manual'&&s.stage!=='ready')this.operation?.abort();
      this.set({prefs});await this.persist();return s;
    }
    if(this.operation){
      if(cmd==='pause'||cmd==='cancel'){this.stopAs=cmd;this.operation.abort()}
      return s;
    }
    if(cmd==='ack'&&s.stage==='completed')this.set({prompt:0,stage:'idle'});
    if(cmd==='show'&&['ready','deferred'].includes(s.stage))this.set({stage:'ready',prompt:Date.now()});
    if(cmd==='later'){
      if(['ready','deferred'].includes(s.stage))this.set({stage:'deferred',prompt:0,message:'新版本等待安装'});
      else this.set({remind:Date.now()+86400000,message:'已推迟提醒 24 小时'});
    }
    if(cmd==='ignore'&&s.release){
      const ignored=s.ignored===s.release.version?'':s.release.version;
      this.set({ignored,message:ignored?'已忽略此版本':'已取消忽略'});
    }
    if(cmd==='cancel'&&s.release&&s.stage==='paused'){
      await fs.rm(this.file+'.part',{force:true});this.set({stage:'available',bytes:0,message:'下载已取消'});
    }
    if(cmd!=='check'&&cmd!=='download'){await this.persist();return s}
    if(s.stage==='ready'||s.stage==='deferred'&&cmd!=='check')return s;
    const retained=s.stage==='deferred'?{...s}:undefined;
    if(cmd==='download'&&!s.release)return s;
    const controller=this.operation=new AbortController();
    this.automatic=auto||cmd==='check'&&s.prefs.mode==='automatic';this.stopAs='pause';
    try{
      if(cmd==='check'){
        this.set({stage:'checking',message:'正在检查 GitHub 正式发布信息…',checked:Date.now()});
        const found=await discover(s.current,s.kind,s.prefs.channel,this.key,AbortSignal.any([controller.signal,AbortSignal.timeout(25000)]),this.send);
        controller.signal.throwIfAborted();
        if(retained?.release&&(!found||compare(found.release.version,retained.release.version)<=0)){
          this.set({stage:'deferred',message:'现有安装包已是最新版本，等待安装'});return s;
        }
        if(!found){this.snapshot=undefined;this.set({stage:'latest',message:'当前已是最新版本',release:undefined,bytes:0});return s}
        const {raw,sig,release}=found;
        this.snapshot={raw:raw.toString('base64'),sig:sig.toString('base64'),version:release.version};
        this.set({stage:'available',release,bytes:0,downloaded:0,message:s.ignored===release.version?'已忽略此版本':'发现新版本'});
        if(s.ignored===release.version||s.prefs.mode!=='automatic')return s;
      }
      const release=s.release!;
      await this.directory(path.join(this.folder,'downloads'));await this.directory(path.dirname(this.file));
      if(await this.verify().then(()=>true,()=>false)){
        controller.signal.throwIfAborted();
        this.set({stage:'ready',message:'更新已准备就绪',downloaded:Date.now(),prompt:Date.now(),bytes:release.asset.size});return s;
      }
      const part=this.file+'.part';
      this.set({stage:'downloading',message:'正在下载更新',speed:0});
      await this.persist();
      for(let attempt=0;;attempt++){
        controller.signal.throwIfAborted();
        try{
          await transfer(part,release.version,release.asset,controller.signal,(bytes,speed)=>this.set({bytes,speed}),this.send);
          break;
        }catch(e){
          if(controller.signal.aborted||attempt>=3)throw e;
          this.set({message:'下载中断，即将重试 '+(attempt+1)+'/3'});
          await delay(1500*2**attempt,undefined,{signal:controller.signal});
        }
      }
      this.set({stage:'verifying',message:'正在校验安装包',speed:0});
      await this.verify(part);
      controller.signal.throwIfAborted();
      await fs.rename(part,this.file);
      this.set({stage:'ready',message:'更新已准备就绪',downloaded:Date.now(),prompt:Date.now()});
    }catch(e){
      if(retained&&s.stage==='checking'){
        this.set({stage:'deferred',message:'检查未完成，已保留待安装版本'});return s;
      }
      if(controller.signal.aborted){
        const cancel=String(this.stopAs)==='cancel';
        if(cancel&&s.release)await fs.rm(this.file+'.part',{force:true});
        this.set({stage:!s.release?'idle':cancel?'available':'paused',speed:0,message:cancel?'操作已取消':'下载已暂停',bytes:cancel?0:s.bytes});
      }else{
        const message=e instanceof Error&&/^[\u4e00-\u9fff]|^GitHub/.test(e.message)?e.message:'更新失败，请检查网络、磁盘及文件权限';
        this.set({stage:'failed',message,speed:0});
        if(s.release)this.history(message,s.release.version);
      }
    }finally{this.operation=undefined;this.automatic=false;await this.persist()}
    return s;
  }
  async install(prepare:(s:Status,file:string)=>Promise<()=>Promise<void>>){
    if(this.operation||this.state.stage!=='ready'||!this.state.prompt||!this.state.release)throw Error('请重新确认安装');
    this.set({stage:'preparing',message:'正在复核安装包和保存状态',prompt:0});
    try{
      await this.verify();
      const launch=await prepare(this.state,this.file);
      this.set({stage:'installing',message:'正在准备退出并更新'});await this.persist();
      await launch();
    }catch(e){
      const message=e instanceof Error?e.message:'无法准备安装';
      this.history(message,this.state.release.version);
      const valid=await this.verify().then(()=>true,()=>false);
      this.set({stage:valid?'deferred':'failed',message});
      await this.persist();throw e;
    }
  }
}
