import {cache,type Store} from './index-cache.ts';
import {searchText} from '../shared/knowledge.ts';
import {parentPort,workerData} from 'node:worker_threads';
import {KnowledgeIndex,type IndexedNote} from './knowledge-index.ts';
import {Vault} from './vault.ts';

const index=new KnowledgeIndex({} as Vault);
const {root,profile}=workerData;
async function fallback(cancelled:()=>boolean){
  const v=await Vault.open(root);
  if(v.root!==root)throw Error('目录已改变');
  for(const doc of index.values()){
    if(cancelled())return;
    if(!doc.cached)continue;
    try{
      const {stamp,note}=await v.indexFile(doc.path);
      if(stamp===doc.stamp&&note){doc.text=note.text;doc.folded=searchText(note.text);doc.cached=false}
    }catch{/* A later refresh will remove inaccessible files. */}
  }
}
parentPort!.on('message',async ({changes,request,id,signal,persistent})=>{
  if(changes){
    for(const [,n] of changes)if(n)n.folded=searchText(n.text);
    index.receive(changes);return
  }
  const cancelled=()=>Atomics.load(signal as Int32Array,0)!==0;
  let disk:Store|undefined;
  try{
    const [q,t,f,d,n,sort]=request;
    if(cancelled())return;
    let hits:Map<string,string>|undefined;
    if(persistent){
      try{
        disk=await cache(profile,root);
        if(disk&&!cancelled())hits=disk.matches(searchText(q.trim()));
      }catch{disk?.close();disk=undefined}
      if(!disk)await fallback(cancelled);
    }
    const hydrate=(item:IndexedNote)=>item.cached&&disk&&item.stamp?disk.get(item.path,item.stamp)??item:item;
    const result=index.query(q,t,f,d,n,cancelled,hits,sort,hydrate);
    parentPort!.postMessage({id,result});
  }catch{parentPort!.postMessage({id,error:true})}
  finally{disk?.close()}
});
