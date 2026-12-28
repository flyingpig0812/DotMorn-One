import {native} from './native-harness.mjs';
import {mockStorage} from './sync-fixture.ts';
import {readFile,writeFile,unlink,readdir,mkdir} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';

for (const provider of ['webdav','s3']){
 const server=await mockStorage();
 const name='新文档.md';
 try{
  await native(async({p,invoke,root,profile})=>{
    await p.getByText('新文档',{exact:true}).first().waitFor();
    const request=(kind,extra={})=>invoke('sync:run',root,{kind,...extra});
    const go=async(kind,extra)=>{
      const result=await request(kind,extra);
      if(result.error)console.error(server.requests.slice(-6),await readdir(root,{recursive:true}));assert.ok(!result.error,provider+' '+kind+' '+result.message);return result;
    };
    const rejected=async(kind,extra,match)=>{
      const res=await request(kind,extra);assert.equal(res.error,true,kind+' should fail');
      if(match)assert.match(res.message,match);return res;
    };
    const file=(f=name)=>path.join(root,f),read=(f=name)=>readFile(file(f),'utf8'),write=(v,f=name)=>writeFile(file(f),v);
    const key=f=>'DotMorn-One/'+f,remote=(f=name)=>server.files.get(key(f))?.toString();
    const config={...(await go('status')).config,provider,endpoint:server.endpoint+(provider==='s3'?'':'/dav'),
      bucket:'bucket',username:'loopback',auto:true,startup:false};
    const keys={access:randomUUID(),password:randomUUID()};
    const prefs={config,keys};
    const resp=await go('configure',prefs);
    assert.equal(resp.saved,'encrypted');assert.ok(!JSON.stringify(resp).includes(keys.password));
    const dir=path.join(profile,'sync',(await readdir(path.join(profile,'sync')))[0]);
    assert.ok(!(await readFile(path.join(dir,'profile.json'),'utf8')).includes(keys.password));
    await go('mkdir',prefs);await go('test',prefs);
    assert.equal(server.files.has(key(name)),false);
    if(provider==='s3')server.put('',Buffer.alloc(0));
    server.put('子目录/远端 #& x.md','中文远端');
    server.put('远端2.md','');server.put('远端3.md','第三项');
    assert.ok((await go('browse',prefs)).folders.includes(key('子目录')));
    const preview=async()=> (await go('preview')).plan;
    const apply=(plan,extra={})=>go('apply',{id:plan.id,...extra});
    const choices=(choice,text)=>({decisions:{[name]:{choice,text}}});
    const mark=server.requests.length;
    let plan=await preview();
    assert.ok(plan.first);assert.equal(plan.changes.length,4);
    assert.equal(server.requests.slice(mark).some(s=>/^(PUT|MKCOL|POST|DELETE)/.test(s)),false);
    assert.equal((await apply(plan)).changed,true);
    assert.equal(await read('子目录/远端 #& x.md'),'中文远端');assert.equal(remote(),'原文');
    assert.equal(await read('远端2.md'),'');
    assert.equal((await preview()).changes.length,0);
    await write('左侧');server.put(name,'右侧');
    plan=await preview();assert.equal(plan.changes[0].kind,'conflict');
    const {comparison}=await go('compare',{id:plan.id,path:name});
    assert.deepEqual([comparison.local,comparison.remote,comparison.base],['左侧','右侧','原文']);
    await apply(plan,choices('both'));
    assert.ok((await readdir(root)).some(f=>f.includes('远端副本')));
    assert.equal(remote(),'左侧');
    await write('a');server.put(name,'b');
    plan=await preview();await apply(plan,choices('merge','ab'));
    assert.equal(await read(),'ab');assert.equal(remote(),'ab');
    await write('未保存');plan=await preview();
    await rejected('apply',{id:plan.id,dirty:[name]},/未保存/);
    assert.equal(remote(),'ab');
    plan=await preview();await write('新版本');
    await rejected('apply',{id:plan.id},/变化/);
    assert.equal(remote(),'ab');
    plan=await preview();server.put(name,'远端新版本');
    await rejected('apply',{id:plan.id},/变化/);assert.equal(remote(),'远端新版本');
    await apply(await preview(),choices('remote'));assert.equal(await read(),'远端新版本');
    const extra='待删除.md';await write('删除前',extra);
    await apply(await preview());await unlink(file(extra));
    plan=await preview();assert.ok(plan.danger&&plan.deletes===1);
    await rejected('apply',{id:plan.id},/确认删除/);
    await rejected('apply',{id:(await preview()).id,approveDeletes:true},/再次确认/);assert.ok(remote(extra));
    // Some S3-compatible servers validate PUT but ignore If-Match on DELETE.
    // A newer object must survive. An unrelated upload must still be possible.
    server.errors.unsafeDelete=true;
    const limited=await go('test',prefs);
    assert.equal(limited.conditionalDelete,false);
    await write('保留删除前的远端，允许其他上传');
    const guarded=await apply(await preview(),{approveDeletes:true,approveRisk:true});
    assert.match(guarded.message,/已保留 1 个远端文件/);
    assert.equal(remote(extra),'删除前');
    assert.equal(remote(),'保留删除前的远端，允许其他上传');
    assert.ok(!server.requests.includes('DELETE '+key(extra)));
    assert.deepEqual((await preview()).changes.map(c=>c.path),[extra]);
    server.errors.unsafeDelete=false;
    await apply(await preview(),{approveDeletes:true,approveRisk:true});assert.equal(remote(extra),undefined);
    server.files.delete(key('远端3.md'));
    await apply(await preview(),{approveDeletes:true,approveRisk:true});
    await assert.rejects(read('远端3.md'),{code:'ENOENT'});
    await write('新内容');await go('auto',{trigger:'保存'});assert.equal(remote(),'新内容');
    await go('pause');await rejected('preview');await go('resume');
    server.errors.status=503;assert.ok((await rejected('preview')).retryAt>0);server.errors.status=0;
    if(provider==='webdav'){
      // Apache mod_dav may omit the write validator, then briefly give weak
      // validators. Wait for a strong one and verify the returned bytes.
      server.errors.omitPutTag=true;
      server.errors.weakHeads=2;
      await go('test',prefs);
      await write('新保存的内容');
      await apply(await preview());
      assert.equal(remote(),'新保存的内容');
      server.errors.swapWrite=true;
      await write('相同长度也不能覆盖');
      await rejected('apply',{id:(await preview()).id},/变化/);
      assert.notEqual(remote(),await read());
      server.errors.swapWrite=false;
      server.errors.omitPutTag=false;
      assert.equal((await preview()).changes[0].kind,'conflict');
      await apply(await preview(),choices('local'));
      assert.equal(remote(),'相同长度也不能覆盖');
      server.errors.brokenList=true;await rejected('preview');server.errors.brokenList=false;
      server.errors.weak=true;await rejected('preview',{},/ETag/);server.errors.weak=false;
    }else{
      const data=Buffer.alloc(9*1024*1024,31);await mkdir(file('资源'));await write(data,'资源/附件.zip');
      await apply(await preview());assert.ok(server.files.get(key('资源/附件.zip')).equals(data));
      server.put('资源/远端.zip',data);
      await apply(await preview());assert.ok((await readFile(file('资源/远端.zip'))).equals(data));
    }
    server.errors.ignoreConditions=true;await rejected('test',prefs,/忽略条件/);server.errors.ignoreConditions=false;
    await write('一','1.md');await write('二','2.md');
    server.errors.failAfter=1;await rejected('apply',{id:(await preview()).id});server.errors.failAfter=0;
    plan=await preview();assert.equal(plan.changes.length,1);await apply(plan);
    server.errors.delay=350;
    const running=request('preview');
    for(let i=0;i<30&&!(await go('status')).busy;i++)await sleep(10);
    await rejected('preview',{},/其他同步/);await go('stop');
    assert.ok((await running).error);server.errors.delay=0;
    const entries=await readdir(dir,{recursive:true});
    const journal=path.join(dir,entries.find(f=>f.endsWith('state.log')));
    await writeFile(journal,'partial');await rejected('preview',{},/基线损坏/);
    await go('reset');assert.ok((await preview()).first);
    assert.ok((await go('history')).log.some(e=>e.status==='已停止'));
    await go('forget');await rejected('preview');
    await go('configure',{config:{...config,provider:'local'}});
  },async({profile,root})=>{
    await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
    await writeFile(path.join(root,name),'原文');
  });
  console.log('PASS: '+provider+' loopback native sync, conditional writes, merge, deletes, dirty guards, retry, cancellation & damaged baseline');
 }finally{server.close()}
}
