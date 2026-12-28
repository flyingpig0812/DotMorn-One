import {promises as fs} from 'node:fs';
import path from 'node:path';
import {activeMode,defaults,remoteMode,retryDelays,type SyncRequest,type SyncReply,type SyncConfig,type SyncKeys,type Log} from '../../../../src/shared/sync.ts';
import {GitService} from '../git-service.ts';
import {SyncRun,type Host} from './engine.ts';
import {Baseline,directory,atomic,optional} from './store.ts';
import {cleanConfig,hash,folded,SyncProblem,identity,issue,target} from './policy.ts';
import {connect,probe} from './remote.ts';

type SecureStore={isEncryptionAvailable():boolean;encryptString(s:string):Buffer;decryptString(b:Buffer):string};
type Profile={config:SyncConfig;secret?:string;last:number;ready:boolean};
type Runtime=Omit<Host,'progress'|'changed'|'check'>&{
  current:()=>boolean;drafts:()=>Promise<string[]>;refresh:()=>Promise<void>;secure:SecureStore;profile:string;
};
const empty=():SyncKeys=>({access:'',password:''});
const period=30*86400000;
export class SyncManager{
  runtime:Runtime;dir:string;
  profile:Profile={config:{...defaults},last:0,ready:false};
  keys=empty();saved:SyncReply['saved']='none';
  logs:Log[]=[];message='';progress='';busy=false;retryAt=0;attempts=0;blocked=false;
  task?:SyncRun;signal=new AbortController();dirty=new Set<string>();recovered=new Set<string>();changed=false;
  constructor(runtime:Runtime){
    this.runtime=runtime;
    this.dir=path.join(runtime.profile,'sync',runtime.history.key);
  }
  get config(){return this.profile.config}
  private async storage(){
    const relative=path.relative(this.runtime.vault.root,this.dir);
    if(!relative||!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative))throw new SyncProblem('同步配置必须在笔记库外。');
    await directory(path.dirname(this.dir));
    return directory(this.dir);
  }
  private get file(){return path.join(this.dir,'profile.json')}
  private get logfile(){return path.join(this.dir,'activity.json')}
  private get location(){
    const id=target(this.config);
    return path.join(this.dir,this.config.provider==='s3'?hash(id+'|'+this.keys.access):id);
  }
  private trim(){this.logs=this.logs.filter(r=>r.at>Date.now()-period).slice(0,300)}
  async init(){
    try{
      // Windows 可能以 8.3 短路径传入用户目录，先解析宿主目录，再校验同步子目录。
      const profile=await fs.realpath(this.runtime.profile);
      this.dir=path.join(profile,'sync',this.runtime.history.key);
      const relative=path.relative(this.runtime.vault.root,this.dir);
      if(!relative||!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative))throw new SyncProblem('同步配置必须在笔记库外。');
      const raw=await optional(this.file);
      if(raw){
        const info=JSON.parse(raw) as Profile;
        this.profile={config:cleanConfig(info.config),last:Number(info.last)||0,ready:info.ready===true,secret:info.secret};
        if(info.secret){
          try{this.keys=JSON.parse(this.runtime.secure.decryptString(Buffer.from(info.secret,'base64')));this.saved='encrypted'}
          catch{this.saved='locked';this.blocked=true;this.message='凭据不可用，请重新填写。'}
        }
      }
      this.logs=JSON.parse(await optional(this.logfile)??'[]');
      const oldCount=this.logs.length;
      this.trim();
      if(oldCount!==this.logs.length)await this.storage().then(()=>atomic(this.logfile,JSON.stringify(this.logs)));
    }catch{this.logs=[];this.blocked=true;this.message='本机同步配置或记录异常，请重新核对设置。'}
    return this;
  }
  stop(){
    this.signal.abort();
    if(!this.busy)void this.release();
  }
  private async release(){
    const task=this.task;this.task=undefined;
    if(task)await task.dispose();
  }
  private report(extra:Partial<SyncReply>={}):SyncReply{
    return {config:this.config,busy:this.busy,message:this.message,last:this.profile.last,saved:this.saved,
      retryAt:this.retryAt,blocked:this.blocked,progress:this.progress,hasConflict:this.task?.plan?.changes.some(c=>c.kind==='conflict'),pending:this.task?.plan?.changes.length??0,...extra};
  }
  private async persist(info=this.profile){
    await this.storage();
    await atomic(this.file,JSON.stringify(info));
    this.profile=info;
  }
  private input(c:SyncConfig,k?:SyncKeys){
    if(!remoteMode(c.provider))return empty();
    const prev=identity(c)===identity(this.config)?this.keys:empty();
    if(k&&(typeof k.password!=='string'||typeof k.access!=='string'||k.password.length>8192||k.access.length>1024))throw new SyncProblem('凭据格式有误。');
    const keys={password:k?.password||prev.password,access:c.provider==='s3'?k?.access||prev.access:''};
    if(!keys.password||c.provider==='s3'&&!keys.access)throw new SyncProblem('请填写凭据。更改服务地址、账号或目标后需重新输入。');
    return keys;
  }
  private async configure(req:SyncRequest){
    const config=cleanConfig(req.config!),keys=this.input(config,req.keys);
    const changed=target(config)!==target(this.config)||keys.access!==this.keys.access;
    let saved:SyncReply['saved']='none',secret:string|undefined;
    if(keys.password){
      saved='session';
      try{
        if(this.runtime.secure.isEncryptionAvailable()){
          secret=this.runtime.secure.encryptString(JSON.stringify(keys)).toString('base64');saved='encrypted';
        }
      }catch{ /* 安全存储不可用时不写入任何明文凭据。 */ }
    }
    await this.persist({config,secret,last:changed?0:this.profile.last,ready:!changed&&this.profile.ready});
    this.keys=keys;this.saved=saved;
    this.message=saved==='session'?'已保存设置。凭据仅本次会话有效。':activeMode(config.provider)&&!this.profile.ready?'已保存设置，请先手动同步。':'已保存同步设置。';
    this.blocked=false;this.retryAt=0;this.attempts=0;
  }
  private check=(file?:string)=>{
    if(this.signal.signal.aborted||!this.runtime.current())throw new SyncProblem('同步已停止。');
    if((!file&&this.config.provider==='git'&&this.dirty.size)||file&&(this.dirty.has(folded(file))||this.recovered.has(folded(file))))throw new SyncProblem('存在未保存内容或待恢复草稿，请先处理后再同步。');
  };
  private host():Host{
    return {...this.runtime,check:this.check,progress:s=>{this.progress=s},changed:()=>{this.changed=true}};
  }
  private async start(){
    if(!this.config.prefix)throw new SyncProblem('请选择专用的远端子目录或前缀。');
    await this.storage();
    const dir=await directory(this.location);
    for(const name of await fs.readdir(dir))if(/^[a-f0-9-]{36}\.(part|upload|merge)$/.test(name))await fs.unlink(path.join(dir,name)).catch(()=>{});
    const remote=await connect(this.config,this.keys,this.signal.signal);
    this.task=new SyncRun(this.host(),this.config,remote,new Baseline(dir));
    await this.task.preview();
  }
  private async operate(req:SyncRequest):Promise<Partial<SyncReply>>{
    const kind=req.kind;
    if(kind==='auto'&&this.blocked)return {error:true,message:'有待处理项，请先完成手动预览。'};
    if(!['apply','compare'].includes(kind))await this.release();
    this.check();
    if(kind==='configure'){await this.configure(req);return {}}
    if(kind==='pause'||kind==='resume'){
      await this.persist({...this.profile,config:{...this.config,paused:kind==='pause'}});
      this.message=kind==='pause'?'已暂停同步。':'已继续同步。';this.retryAt=0;return {};
    }
    if(kind==='forget'){
      await this.persist({...this.profile,secret:undefined,ready:false,config:{...this.config,auto:false}});
      this.saved='none';this.keys=empty();this.message='已移除本机同步凭据。';return {};
    }
    if(kind==='reset'&&remoteMode(this.config.provider)){
      await this.storage();await directory(this.location);
      await new Baseline(this.location).reset();
      await this.persist({...this.profile,ready:false,last:0});
      this.message='旧基线已隔离，请手动预览。';this.blocked=false;return {};
    }
    if(['test','browse','mkdir'].includes(kind)){
      const c=cleanConfig(req.config!);
      if(!remoteMode(c.provider))throw new SyncProblem('请选择远端存储。');
      const client=await connect(c,this.input(c,req.keys),this.signal.signal);
      try{
        if(kind==='mkdir'){if(!c.prefix)throw new SyncProblem('请先填写目录。');await client.mkdir(c.prefix);return {message:'目标目录已创建或已存在。'}}
        const folders=await client.browse();
        if(kind==='test'){
          if(!c.prefix)throw new SyncProblem('请选定专用目录后再测试。');
          await probe(client);
          return {message:'测试通过 · 可列出目录、读写及条件删除。'};
        }
        return {folders,message:folders.length?'请选择子目录。':'未发现子目录。'};
      }finally{client.close()}
    }
    if(!activeMode(this.config.provider)||this.config.paused)throw new SyncProblem('当前未启用同步或已暂停。');
    if(kind==='compare'){
      if(!this.task||this.task.plan?.id!==req.id)throw new SyncProblem('请重新预览。');
      return {comparison:await this.task.compare(req.path||'')};
    }
    if(!['apply','auto','preview'].includes(kind))throw new SyncProblem('无效的同步操作。');
    const scheduled=kind==='auto';
    if(scheduled&&(!this.config.auto||!this.profile.ready||this.blocked||Date.now()<this.retryAt)){
      this.blocked=true;this.message='自动同步尚未就绪，请先手动同步并确认结果。';return {error:true};
    }
    this.recovered=new Set((await this.runtime.drafts()).map(folded));
    if(this.config.provider==='git'){
      if(this.dirty.size||this.recovered.size)throw new SyncProblem('请先处理未保存内容和草稿。');
      try{
        const count=await this.runtime.mutate(()=>new GitService(this.runtime.vault.root).syncScoped(this.config,this.host()));
        this.message='Git 同步完成 · 自动提交 '+count+' 个文件。';
      }catch(e){
        if(e instanceof SyncProblem)throw e;
        if((e as Error)?.message?.includes('远端操作未完成'))throw new SyncProblem('Git 连接未完成，请检查网络与远端配置。',true);
        throw new SyncProblem('Git 同步未完成，请在高级管理中检查仓库、权限和网络。');
      }
    }else{
      if(kind!=='apply')await this.start();
      const plan=this.task?.plan;
      if(!plan||kind==='apply'&&plan.id!==req.id)throw new SyncProblem('预览已过期，请重新预览。');
      if(kind==='preview'||scheduled&&(plan.first||plan.danger||plan.deletes||plan.changes.some(c=>c.kind==='conflict'))){
        this.message=plan.first?'首次同步，请核对两端文件。':plan.danger?'检测到空目录或批量删除，已暂停。':'预览完成，请核对变更。';
        this.blocked=true;
        return {plan};
      }
      if(!this.profile.ready||plan.first)await probe(this.task!.remote);
      await this.task!.apply(scheduled?{kind:'apply',id:plan.id}:req);
      this.message=plan.oversize?.length?'部分同步 · 附件超过 128 MiB，已跳过 '+plan.oversize.length+' 项。':'同步完成 · '+this.task!.completed+' 项变更，'+plan.unchanged+' 项未变化。';
    }
    this.check();
    await this.persist({...this.profile,ready:true,last:Date.now()});
    this.blocked=false;this.retryAt=0;this.attempts=0;return {};
  }
  async request(req:SyncRequest):Promise<SyncReply>{
    if(req.kind==='status')return this.report();
    if(req.kind==='history'){this.trim();return this.report({log:this.logs,plan:this.task?.plan})}
    if(req.kind==='stop'){this.stop();return this.report({message:'正在停止，已完成的文件会保留。'})}
    if(req.kind==='guard'||!this.busy&&['auto','preview','apply'].includes(req.kind)){
      this.dirty=new Set((req.dirty||[]).map(folded));
      if(req.kind==='guard')return this.report();
    }
    if(this.busy)return this.report({message:'正在处理其他同步操作。',error:true});
    this.busy=true;this.changed=false;this.signal=new AbortController();this.progress='正在检查…';
    const start=Date.now(),tracked=['preview','apply','auto'].includes(req.kind);
    let result:Partial<SyncReply>={},status:Log['status']='成功';
    try{
      result=await this.operate(req);
      if(result.plan||result.error)status='待确认';
    }catch(e){
      const problem=issue(e);
      status=this.signal.signal.aborted?'已停止':'失败';
      result={error:true,message:status==='已停止'?'同步已停止。':problem.message};
      if(tracked){
        this.message=result.message!;
        this.blocked=!problem.retry||status==='已停止';
        this.retryAt=this.blocked?0:Date.now()+retryDelays[Math.min(this.attempts++,3)];
      }
    }finally{
      const count=this.task?.completed||0;
      if(this.changed&&this.runtime.current())await this.runtime.refresh().catch(()=>{});
      if((!result.plan&&req.kind!=='compare'&&!(req.kind==='auto'&&this.blocked&&this.task?.plan&&status==='待确认'))||this.signal.signal.aborted)await this.release();
      if(tracked){
        this.logs.unshift({at:Date.now(),provider:this.config.provider,status,detail:this.message,trigger:req.kind==='auto'?req.trigger||'定时':'手动',count,elapsed:Date.now()-start});
        this.trim();
        await this.storage().then(()=>atomic(this.logfile,JSON.stringify(this.logs))).catch(()=>{this.message+=' 本机记录保存失败。'});
      }
      this.busy=false;this.progress='';
    }
    return this.report({...result,changed:this.changed});
  }
}
