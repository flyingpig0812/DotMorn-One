import {parentPort,workerData} from 'node:worker_threads';
import {Vault} from './vault.ts';
import {parse,type IndexedNote} from './knowledge-index.ts';
import {cache} from './index-cache.ts';
import {isTemplate} from '../shared/knowledge.ts';
import {applyRules} from './index-settings.ts';
import {statSync} from 'node:fs';
const {root,profile,mode,rebuild,prefs}=workerData;
const signal:Int32Array=workerData.signal;
const send=(value:unknown)=>parentPort!.postMessage(value);
const threads=mode==='节能'?2:mode==='高性能'?12:8;
let checkAt=0;
function checkpoint(){
  while(Atomics.load(signal,0)===1)Atomics.wait(signal,0,1);
  if(Atomics.load(signal,0)===2)throw Error('cancel');
  if(Date.now()>=checkAt){
    checkAt=Date.now()+350;
    if(!statSync(root,{throwIfNoEntry:false})?.isDirectory())throw Error('missing');
  }
}
const pending=[''];
parentPort!.on('message',p=>{
  const i=pending.indexOf(p);
  if(i>0)pending.unshift(...pending.splice(i,1));
});
async function run(){
  checkpoint();
  const vault=await Vault.open(root);
  if(vault.root!==root)throw Error('笔记库发生变化');
  applyRules(profile,vault,prefs);
  let excluded=0;vault.excluded=()=>excluded++;
  const errors:string[]=[];
  const files:string[]=[];
  const issue=(p:string)=>{if(errors.length<100)errors.push(p);send({issue:p||'根目录'})};
  while(pending.length){
    checkpoint();
    await Promise.all(pending.splice(0,Math.min(threads,4)).map(async parent=>{
      const list=await vault.level(parent,issue).catch(err=>{if(!parent)throw err;issue(parent);return []});
      for(let i=0;i<list.length;i+=200){
        checkpoint();
        const items=list.slice(i,i+200);
        send({branch:{parent,items},excluded});
        for(const item of items){
          if(item.children)pending.push(item.path);
          else if(/\.md$/i.test(item.path)&&!isTemplate(item.path))files.push(item.path);
        }
      }
    }));
  }
  send({total:files.length,excluded});
  let disk=prefs.persistent?await cache(profile,root,true).catch(()=>{issue('本地索引不可用，已切换为内存检索');return undefined}):undefined;
  let cached=0;
  let stamps:Map<string,string>|undefined;
  const disable=()=>{disk?.close();disk=undefined;issue('索引缓存异常，已回退内存')};
  try{stamps=disk?.stamps()}catch{disable()}
  try{
  let batch:IndexedNote[]=[],dirty:IndexedNote[]=[],last=Date.now(),done=0;
  let reused:string[]=[];
  function flush(current:string){
    try{disk?.write(dirty)}catch{disable()}
    for(const note of batch){
      note.folded='';
      if(disk){note.cached=true;note.text=''}
    }
    let bytes=0;
    try{bytes=disk?.bytes()??0}catch{disable()}
    send({docs:batch,reused,current,done,bytes,cached});
    batch=[];dirty=[];reused=[];last=Date.now();
  }
  const gone=new Set<string>();
  const folder=(p:string)=>p.slice(0,Math.max(0,p.lastIndexOf('/')));
  let cursor=0;
  await Promise.all(Array.from({length:threads},async()=>{
    while(cursor<files.length){
      checkpoint();
      const p=files[cursor++],parent=folder(p);
      if(gone.has(parent)){done++;continue}
      try{
        let doc:IndexedNote|undefined;
        const previous=workerData.stamps.get(p);
        const known=disk?stamps?.get(p):previous;
        const result=await vault.indexFile(p,rebuild?undefined:known);
        if(!result.note&&previous===result.stamp&&(!disk||known===previous)){
          cached++;reused.push(p);done++;
          if(reused.length>=500||Date.now()-last>=150)flush(p);
          continue;
        }
        if(!result.note&&disk){
          try{doc=disk.get(p,result.stamp);if(doc)cached++}catch{disable()}
        }
        if(!doc){
          const {note,stamp}=result.note?result:await vault.indexFile(p);
          if(!note)throw Error();
          doc=parse(p,note,stamp);dirty.push(doc);
        }
        batch.push(doc);
      }catch(e){
        if(parent&&(e as NodeJS.ErrnoException).code==='ENOENT'&&!statSync(root+'/'+parent,{throwIfNoEntry:false})){
          gone.add(parent);issue(parent+' · 目录已移除');done++;continue;
        }
        const message=e instanceof Error?e.message:'';
        issue(p+' · '+(message.includes('索引')||message.includes('限制')?'文件过大或类型不支持':
          message.includes('EACCES')?'无访问权限':message.includes('ENOENT')?'文件已移动':'无法读取或解析'));
      }
      done++;
      if(batch.length>=100||Date.now()-last>=150)flush(p);
    }
  }));
  checkpoint();flush('');
  try{
    disk?.prune(new Set(files.filter(p=>!gone.has(folder(p)))),checkpoint);
    checkpoint();disk?.complete(errors);
  }catch(e){if(['missing','cancel'].includes((e as Error).message))throw e;disable()}
  }finally{disk?.close()}
  send({complete:true});
}
run().catch(e=>send(e.message==='missing'?{missing:true}:{fatal:true})).finally(()=>parentPort!.close());
