import {mkdtemp,realpath,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {Vault} from '../tests/reference/main/vault.ts';
import {History} from '../tests/reference/main/history.ts';
import {scanLocal} from '../tests/reference/main/sync/engine.ts';
import {difference} from '../tests/reference/main/sync/policy.ts';
import {defaults} from '../src/shared/sync.ts';
const temp=await realpath(await mkdtemp(path.join(tmpdir(),'DotMorn-One-Sync-Bench-')));
const root=path.join(temp,'notes');
const tick=monitorEventLoopDelay({resolution:10});
try{
  await mkdir(root);
  const vault=await Vault.open(root),profile=path.join(temp,'profile');
  const history=await new History(vault,profile).init();
  const host={vault,history,check(){},progress(){},changed(){},mutate:fn=>fn()};
  let created=0;
  for(const size of [1000,10000,50000]){
    const notes=Array.from({length:size-created},(_,i)=>i+created);
    for(const dir of new Set(notes.map(i=>String(Math.floor(i/500)))))await mkdir(path.join(root,dir),{recursive:true});
    for(let i=0;i<notes.length;i+=24)await Promise.all(notes.slice(i,i+24).map(n=>writeFile(
      path.join(root,String(Math.floor(n/500)),n+'.md'),'# 技术记录 '+n+'\n- [ ] 登录验证\n'+'sample '.repeat(120))));
    created=size;tick.enable();tick.reset();
    const a=performance.now(),first=await scanLocal(host,defaults,new Map()),b=performance.now();
    const next=await scanLocal(host,defaults,first.files),c=performance.now();
    const delta=difference(first.files,next.files,first.files);
    const d=performance.now();
    assert.equal(first.hashed,size);assert.equal(next.hashed,0);assert.equal(delta.changes.length,0);
    const event=Number((tick.max/1e6).toFixed(1));tick.disable();
    console.log(JSON.stringify({size,coldMs:Math.round(b-a),warmMs:Math.round(c-b),planMs:Math.round(d-c),hashed:next.hashed,unchanged:delta.unchanged,scanMaxDelayMs:event,rssMiB:Math.round(process.memoryUsage().rss/1048576)}));
    if(size===50000){
      const timings=[];
      for(let i=0;i<100;i++){
        const name='0/'+i+'.md',note=await vault.read(name),t=performance.now();
        const result=await vault.save(name,note.text+'变更 '+i,note.revision,true);
        assert.ok(result.ok);timings.push(performance.now()-t);
      }
      const begin=performance.now(),changed=await scanLocal(host,defaults,first.files);
      const plan=difference(first.files,changed.files,first.files);
      assert.equal(changed.hashed,100);assert.equal(plan.changes.length,100);
      timings.sort((a,b)=>a-b);
      console.log(JSON.stringify({saves:100,p50Ms:+timings[49].toFixed(2),p95Ms:+timings[94].toFixed(2),changed:changed.hashed,plan:plan.changes.length,totalMs:Math.round(performance.now()-begin)}));
    }
  }
}finally{await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150})}
