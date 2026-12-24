import {Worker} from 'node:worker_threads';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import type {Entry} from '../shared/contracts.ts';
import {attach,type Action,type Mode,type Progress} from '../shared/background.ts';
import type {History} from './history.ts';
import type {KnowledgeIndex,IndexedNote} from './knowledge-index.ts';
import {SearchHost} from './search-host.ts';
import {defaults,type Preferences} from '../shared/scan-rules.ts';
import {cachePath} from './index-cache.ts';
export class LibraryJobs{
  readonly id=randomUUID();
  readonly search:SearchHost;
  private worker?:Worker;
  private token=0;
  private signal=new Int32Array(new SharedArrayBuffer(4));
  private tree:Entry[]=[];
  private byFolder=new Map<string,Entry[]>();
  private dirty=false;
  private closed=false;
  private memoryOnly=false;
  private timer?:NodeJS.Timeout;
  private backup=true;
  private revision=0;
  private draining=Promise.resolve();
  private finalizing=Promise.resolve();
  prefs:Preferences=defaults;
  private mode:Mode='均衡';
  private job!:Progress;
  private poll?:NodeJS.Timeout;
  constructor(readonly root:string,private profile:string,private index:KnowledgeIndex,private history:History,private ready:()=>void){
    this.search=new SearchHost(index,profile,root);
  }
  private stop(){
    this.token++;clearTimeout(this.timer);
    Atomics.store(this.signal,0,2);Atomics.notify(this.signal,0);
    const w=this.worker;
    if(w){
      const exit=new Promise<void>(resolve=>{
        const timer=setTimeout(()=>void w.terminate(),6000);
        w.once('exit',()=>{clearTimeout(timer);resolve()});
      });
      this.draining=Promise.all([this.draining,exit]).then(()=>{});
    }
    this.worker=undefined;
  }
  async close(){
    clearTimeout(this.poll);this.closed=true;this.stop();this.index.close();
    await Promise.allSettled([this.draining,this.finalizing,this.search.stop()]);
    this.tree=[];this.byFolder.clear();
  }
  async reset(prefs:Preferences){
    clearTimeout(this.poll);this.stop();
    await Promise.allSettled([this.draining,this.finalizing,this.search.stop()]);
    this.memoryOnly=false;
    this.prefs=prefs;this.index.reset();this.tree=[];this.byFolder.clear();this.revision++;
    this.search.persistent=prefs.persistent;
  }
  snapshot(version:number){
    const job=this.job;
    if(job.state==='进行中')job.elapsed=Date.now()-job.started;
    return {job,entries:version===Number.MAX_SAFE_INTEGER||version===job.version?undefined:this.tree,cache:cachePath(this.profile,this.root)};
  }
  prioritize(folder:string){if(this.byFolder.has(folder))this.worker?.postMessage(folder)}
  changed(){
    if(this.closed||this.job.state==='失败'||!this.prefs.automatic)return;
    if(this.job.state==='已取消'||this.job.state==='已暂停'||this.job.state==='进行中'){this.dirty=true;return}
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>this.start(false,true),650);
  }
  schedule(){
    clearTimeout(this.poll);
    if(this.closed||this.cancelled||!this.prefs.automatic)return;
    this.poll=setTimeout(()=>{
      if(this.closed)return;
      if(!this.active&&this.job.state==='已完成')this.changed();
      else this.schedule();
    },this.job.found>10000?600000:120000);
    this.poll.unref();
  }
  get cancelled(){return this.job.state==='已取消'}
  get active(){return this.job.state==='进行中'||this.job.state==='已暂停'}
  control(a:Action){
    const j=this.job;
    if(a==='唤醒'){if(!this.cancelled&&!this.active)this.changed();return}
    if(a==='取消'&&['已暂停','进行中'].includes(j.state)){
      clearTimeout(this.poll);this.stop();if(j.phase!=='自动备份')this.index.abandon();j.state='已取消';
    }else if(a==='暂停'&&j.state==='进行中'){
      j.elapsed=Date.now()-j.started;j.state='已暂停';Atomics.store(this.signal,0,1);
    }else if(a==='继续'&&j.state==='已暂停'){
      j.started=Date.now()-j.elapsed;j.state='进行中';Atomics.store(this.signal,0,0);Atomics.notify(this.signal,0);
    }else if(['节能','均衡','高性能'].includes(a)){
      this.prefs.mode=this.mode=j.mode=a as Mode;
    }else if(['重试','检查','重建'].includes(a)&&!['已暂停','进行中'].includes(j.state)){
      this.start(a==='重建');
    }
  }
  start(rebuild=false,maintenance=false,memory=false){
    if(this.closed)return;
    clearTimeout(this.poll);this.stop();this.dirty=false;
    if(memory||rebuild)this.memoryOnly=memory;
    const prefs=this.memoryOnly?{...this.prefs,persistent:false}:this.prefs;
    this.mode=prefs.mode;this.search.persistent=prefs.persistent;
    const token=this.token,signal=this.signal=new Int32Array(new SharedArrayBuffer(4));
    const keep=this.tree.length>0;
    const tree:Entry[]=[],folders=new Map<string,Entry[]>();
    if(!keep)this.tree=tree;
    this.byFolder=folders;
    const seen=new Set<string>();
    const j:Progress=this.job={id:this.id,root:this.root,phase:'扫描目录',state:'进行中',
      excluded:0,reused:0,found:0,folders:0,total:0,done:0,current:'',started:Date.now(),elapsed:0,errors:[],failures:0,
      mode:this.mode,storage:'内存',bytes:0,version:this.revision};
    this.index.begin();
    const issue=(message:string)=>{j.failures++;if(j.errors.length<100)j.errors.push(message)};
    const fail=()=>{
      if(token!==this.token||j.state==='失败')return;
      j.state='失败';issue('后台任务中断，请检查目录权限或重试');this.index.abandon();this.stop();
    };
    void this.draining.then(()=>{
    if(token!==this.token)return;
    const w=this.worker=new Worker(path.join(__dirname,'library-worker.cjs'),{workerData:{
      root:this.root,profile:this.profile,mode:this.mode,rebuild,signal,prefs,
      stamps:rebuild?new Map():new Map(Array.from(this.index.values(),n=>[n.path,n.stamp]))
    }});
    let complete=false,skipped=0;
    w.on('error',fail);
    w.on('exit',()=>{if(w===this.worker)this.worker=undefined;if(!complete)fail()});
    w.on('message',m=>{
      if(token!==this.token)return;
      if(m.missing){issue('笔记库目录已移除或不可访问，已停止扫描');return fail()}
      if(m.fatal)return fail();
      if(m.excluded!==undefined)j.excluded=m.excluded;
      if(m.cached!==undefined)j.reused=m.cached;
      if(m.issue){issue(m.issue);if(j.phase==='建立索引')skipped++;return}
      if(m.branch){
        attach(tree,[m.branch],folders);
        for(const item of m.branch.items)item.children?j.folders++:j.found++;
        if(!keep)j.version=++this.revision;
      }
      if(m.total!==undefined){
        this.tree=tree;j.version=++this.revision;j.phase='建立索引';j.total=m.total;
      }
      if(m.docs){
        j.current=m.current;j.done=m.done;j.bytes=m.bytes;j.storage=j.bytes?'SQLite FTS5':'内存';
        m.reused.forEach((p:string)=>seen.add(p));
        m.docs.forEach((n:IndexedNote)=>seen.add(n.path));
        this.index.append(m.docs);
      }
      if(m.complete){
        complete=true;this.worker=undefined;this.index.finish(seen,skipped);this.ready();
        this.finalizing=finish().catch(fail);
      }
    });
    }).catch(fail);
    const finish=async()=>{
      if(this.backup){
        const checkpoint=async(count:number,file:string)=>{
          while(token===this.token&&j.state==='已暂停')await new Promise(r=>setTimeout(r,100));
          if(token!==this.token)throw Error('已取消');
          j.phase='自动备份';j.done=count;j.current=file;
        };
        await this.history.automatic(checkpoint);
        if(token!==this.token)return;
        this.backup=false;
      }
      j.current='';j.elapsed=Date.now()-j.started;j.state=j.failures?'部分完成':'已完成';
      if(maintenance&&!j.failures)j.elapsed=0;
      if(this.dirty)this.changed();else this.schedule();
    };
  }
}
