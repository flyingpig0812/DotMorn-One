import {Worker} from 'node:worker_threads';
import path from 'node:path';
import type {KnowledgeIndex,IndexedNote} from './knowledge-index.ts';
type Args=[string,string,string,string,number,string?];
type Result=ReturnType<KnowledgeIndex['query']>;
export class SearchHost {
  persistent=true;
  private worker?:Worker;
  private serial=0;
  private pending=new Map<number,{resolve:(r:Result)=>void;reject:(e:Error)=>void;signal:Int32Array;interactive:boolean}>();
  constructor(private index:KnowledgeIndex,private profile:string,private root:string){
    index.mirror=changes=>this.send(changes);

  }
  private send(changes:[string,IndexedNote|null][]){
    if(!this.worker)return;
    // 只传递检索需要的字段，避免复制任务、属性和链接树。
    this.worker.postMessage({changes:changes.map(([key,n])=>[key,n&&{
      path:n.path,title:n.title,text:n.text,tags:n.tags,inbox:n.inbox,stamp:n.stamp,cached:n.cached
    }])});
  }
  private start(){
    const w=this.worker=new Worker(path.join(__dirname,'query-worker.cjs'),{workerData:{profile:this.profile,root:this.root}});
    w.on('message',({id,result,error})=>{
      const task=this.pending.get(id);
      if(!task)return;
      this.pending.delete(id);
      if(error)task.reject(Error('检索失败'));else task.resolve(result);
    });
    w.on('error',()=>this.stop(w));
    w.on('exit',()=>this.stop(w));
    const changes:[string,IndexedNote][]=[];
    for(const item of this.index.values()){
      changes.push([item.path,item]);
      if(changes.length===100)this.send(changes.splice(0));
    }
    if(changes.length)this.send(changes);
    return w;
  }
  cancel(){
    for(const [id,t] of this.pending)if(t.interactive){
      Atomics.store(t.signal,0,1);this.pending.delete(id);t.resolve({items:[],total:0});
    }
  }
  stop(w=this.worker){
    if(!w||w!==this.worker)return;
    this.worker=undefined;
    for(const t of this.pending.values())t.reject(Error('检索线程已关闭'));
    this.pending.clear();return w.terminate();
  }
  query(request:Args,interactive=true){
    if(interactive)this.cancel();
    const w=this.worker??this.start(),id=++this.serial,signal=new Int32Array(new SharedArrayBuffer(4));
    return new Promise<Result>((resolve,reject)=>{
      this.pending.set(id,{resolve,reject,signal,interactive});
      w.postMessage({id,request,signal,persistent:this.persistent});
    });
  }
}
