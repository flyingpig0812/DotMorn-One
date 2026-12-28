import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,writeFile,readFile,mkdir,rm,rename,symlink,unlink,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mockStorage} from '../scripts/sync-fixture.ts';
import {Vault} from './reference/main/vault.ts';
import {History} from './reference/main/history.ts';
import {SyncManager} from './reference/main/sync/manager.ts';
import {cleanConfig,scope,checkNames,validateBody,issue,target,withinLimit,difference,hash,type Index} from './reference/main/sync/policy.ts';
import {defaults,retryDelays,type SyncRequest,type SyncConfig} from '../src/shared/sync.ts';
import {taskInboxPath,inboxMarker} from '../src/shared/contracts.ts';

async function setup(t:TestContext,provider:SyncConfig['provider']='webdav'){
  const tmp=await realpath(await mkdtemp(path.join(tmpdir(),'DotMorn-One-sync-')));
  const root=path.join(tmp,'库'),profile=path.join(tmp,'配置'),server=await mockStorage();
  await mkdir(root);await mkdir(profile);
  t.after(async()=>{server.close();await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:150})});
  const vault=await Vault.open(root),history=await new History(vault,profile).init();
  const flags={live:true,drafts:[] as string[],refresh:0};
  const runtime={vault,history,profile,current:()=>flags.live,refresh:async()=>{flags.refresh++},
    drafts:async()=>flags.drafts,mutate:<T>(job:()=>Promise<T>)=>job(),
    secure:{isEncryptionAvailable:()=>false,encryptString:()=>Buffer.alloc(0),decryptString:()=>''}};
  const manager=await new SyncManager(runtime).init();
  t.after(()=>manager.stop());
  const config={...defaults,provider,endpoint:server.endpoint+(provider==='webdav'?'/dav':''),bucket:'bucket',username:'test'};
  const keys={access:randomUUID(),password:randomUUID()};
  const request=(req:SyncRequest)=>manager.request(req);
  const configure=async(patch:Partial<SyncConfig>={})=>{
    const res=await request({kind:'configure',config:{...config,...patch},keys});
    assert.ok(!res.error,res.message);
    return res;
  };
  const preview=async()=>{
    const r=await request({kind:'preview'});assert.ok(r.plan,r.message);return r.plan;
  };
  const apply=async(opts:Partial<SyncRequest>={})=>{
    const r=await request({kind:'apply',id:manager.task!.plan!.id,...opts});
    assert.ok(!r.error,r.message);return r;
  };
  const file=(name='A.md')=>path.join(root,name);
  const write=(text='原文',name='A.md')=>writeFile(file(name),text);
  const read=(name='A.md')=>readFile(file(name),'utf8');
  const remote=(name='A.md')=>server.files.get('DotMorn-One/'+name)?.toString();
  const start=async()=>{await configure();await write();await preview();await apply()};
  return {tmp,root,profile,runtime,flags,manager,server,config,keys,request,configure,preview,apply,start,write,read,file,remote};
}

test('本地与外部模式不联网，旧库和其他库互相隔离，凭据不会进入配置或回包',async t=>{
  const f=await setup(t);
  assert.equal(f.manager.config.provider,'local');
  await f.configure({provider:'external'});await f.request({kind:'auto'});
  assert.deepEqual(f.server.requests,[]);
  const r=await f.configure();
  assert.equal(r.saved,'session');
  assert.ok(!JSON.stringify(r).includes(f.keys.password));
  assert.ok(!(await readFile(path.join(f.manager.dir,'profile.json'),'utf8')).includes(f.keys.password));
  const next=await new SyncManager(f.runtime).init();
  assert.equal(next.saved,'none');
  assert.ok((await next.request({kind:'preview'})).error);
  const other=path.join(f.tmp,'另一个库');await mkdir(other);
  const vault=await Vault.open(other);
  const second=await new SyncManager({...f.runtime,vault,history:await new History(vault,f.profile).init()}).init();
  assert.equal(second.config.provider,'local');
  assert.notEqual(second.dir,next.dir);
});

for(const p of ['s3','webdav'] as const)test(p+' · T10 中文路径、双向传输、强条件、增量、分页和目录',async t=>{
  const f=await setup(t,p);await f.configure();
  const config=f.manager.config;
  const test=await f.request({kind:'test',config});
  assert.ok(!test.error,test.message);
  await f.write();await mkdir(f.file('研发'));await f.write('技术','研发/方案 #1 & 细节.md');
  for(let i=0;i<4;i++)f.server.put('记录/子目录/测试 '+i+'.md','文档'+i);
  const plan=await f.preview();
  assert.ok(plan.first);assert.equal(plan.changes.length,6);assert.equal(plan.deletes,0);
  await f.apply();
  assert.equal(await f.read('记录/子目录/测试 1.md'),'文档1');
  assert.equal(f.remote('研发/方案 #1 & 细节.md'),'技术');
  f.server.requests.length=0;
  const second=await f.preview();
  assert.equal(second.unchanged,6);assert.equal(second.changes.length,0);
  assert.equal(f.server.requests.filter(s=>s.startsWith('GET DotMorn-One/')).length,0);
  await f.apply();
  await f.write('新版');f.server.put('记录/子目录/测试 1.md','更新');
  assert.equal((await f.preview()).changes.length,2);
  await f.apply();assert.equal(f.remote(),'新版');assert.equal(await f.read('记录/子目录/测试 1.md'),'更新');
  const list=await f.request({kind:'browse',config});
  assert.ok(list.folders?.includes('DotMorn-One/记录'),list.message);
});
test('S3 · 分片写入与下载二进制附件',async t=>{
  const f=await setup(t,'s3');await f.configure();
  const data=Buffer.alloc(9*1024*1024,79);await writeFile(f.file('附件.zip'),data);
  await f.preview();await f.apply();
  assert.equal(hash(f.server.files.get('DotMorn-One/附件.zip')!),hash(data));
  assert.ok(f.server.requests.filter(s=>s==='PUT DotMorn-One/附件.zip').length===2);
  f.server.put('远端.pdf',data);await f.preview();await f.apply();
  assert.equal(hash(await readFile(f.file('远端.pdf'))),hash(data));
});
test('T01 T03 T04 网络断开、认证与读写权限、拒绝不完整的清单和弱版本标识',async t=>{
  const f=await setup(t);await f.start();await f.configure({auto:true});
  f.server.errors.drop=true;
  const offline=await f.request({kind:'auto'});
  assert.ok(offline.error&&offline.retryAt>Date.now()&&!offline.blocked);
  assert.deepEqual(retryDelays,[30000,60000,300000,900000]);
  f.server.errors.drop=false;
  for(const status of [401,403,507]){
    f.server.errors.status=status;
    const r=await f.request({kind:'preview'});
    assert.ok(r.blocked&&r.error&&!r.retryAt);
  }
  f.server.errors.status=0;
  for(const key of ['weak','brokenList'] as const){
    f.server.errors[key]=true;
    assert.ok((await f.request({kind:'preview'})).error);
    f.server.errors[key]=false;
  }
  assert.equal(await f.read(),'原文');assert.equal(f.remote(),'原文');
  const logs=(await f.request({kind:'history'})).log!;
  assert.ok(logs.length>5);
  for(const value of [f.keys.password,f.config.endpoint,f.root,'原文'])assert.ok(!JSON.stringify(logs).includes(value));
});
test('T05 空端和批量删除都需要显式双重批准，覆写前做历史快照',async t=>{
  const f=await setup(t);await f.start();
  await f.configure({auto:true});f.server.files.clear();
  const stopped=await f.request({kind:'auto'});
  assert.ok(stopped.plan?.danger&&stopped.plan.empty&&stopped.blocked);
  assert.equal(await f.read(),'原文');
  assert.ok((await f.request({kind:'apply',id:stopped.plan.id,approveDeletes:true})).error);
  assert.equal(await f.read(),'原文');
  await f.preview();await f.apply({approveDeletes:true,approveRisk:true});
  await assert.rejects(f.read(),{code:'ENOENT'});
  const history=await f.runtime.history.action({kind:'list'});
  assert.ok(history.info.list.some(r=>r.reason.includes('同步前')));
});
test('T06 不可读取的本地根目录不能触发远端删除',async t=>{
  const f=await setup(t);await f.start();
  await rename(f.root,path.join(f.tmp,'临时离线'));
  assert.ok((await f.request({kind:'preview'})).error);assert.equal(f.remote(),'原文');
});
test('T07 双端冲突、共同基线、两份保留、手动合并、删除冲突',async t=>{
  const f=await setup(t);await f.start();
  await f.write('甲');f.server.put('A.md','乙');
  const p=await f.preview();assert.equal(p.changes[0].kind,'conflict');
  const r=await f.request({kind:'compare',id:p.id,path:'A.md'});
  assert.deepEqual(r.comparison,{local:'甲',remote:'乙',base:'原文',text:true,image:false});
  await f.apply({decisions:{'A.md':{choice:'both'}}});assert.equal(f.remote(),'甲');
  const copy=(await readdir(f.root)).find(n=>n.includes('远端副本'))!;
  assert.equal(await f.read(copy),'乙');assert.equal(f.remote(copy),'乙');
  await f.write('本地');f.server.put('A.md','云端');await f.preview();
  await f.apply({decisions:{'A.md':{choice:'merge',text:'合并'}}});
  assert.equal(f.remote(),'合并');assert.equal(await f.read(),'合并');
  await unlink(f.file());f.server.put('A.md','保留');assert.equal((await f.preview()).changes[0].kind,'conflict');
  await f.apply({decisions:{'A.md':{choice:'remote'}}});assert.equal(await f.read(),'保留');
});
test('T08 T15 保护未保存编辑、恢复草稿和预览之后两端的再次编辑',async t=>{
  const f=await setup(t);await f.start();f.server.put('A.md','云端');
  let p=await f.preview();
  assert.ok((await f.request({kind:'apply',id:p.id,dirty:['a.md']})).error);
  f.flags.drafts=['A.md'];p=await f.preview();assert.ok((await f.request({kind:'apply',id:p.id})).error);
  f.flags.drafts=[];p=await f.preview();await f.write('其他程序修改');
  assert.ok((await f.request({kind:'apply',id:p.id})).error);
  assert.equal(await f.read(),'其他程序修改');
  p=await f.preview();f.server.put('A.md','第二次云端编辑');
  assert.ok((await f.request({kind:'apply',id:p.id,decisions:{'A.md':{choice:'local'}}})).error);
  assert.equal(f.remote(),'第二次云端编辑');
});
test('T02 T09 T14 单实例互斥、暂停、停止、切库期间终止传输',async t=>{
  const f=await setup(t);await f.start();
  f.server.errors.delay=90;
  const work=f.request({kind:'preview'});
  assert.ok((await f.request({kind:'preview'})).error);
  await f.request({kind:'stop'});assert.ok((await work).error);
  await f.request({kind:'pause'});assert.ok((await f.request({kind:'preview'})).error);
  await f.request({kind:'resume'});await f.write('切换中');
  const p=await f.preview();
  f.flags.live=false;
  assert.ok((await f.request({kind:'apply',id:p.id})).error);assert.equal(f.remote(),'原文');
});
test('T11 T13 T16 大文件、写满错误、路径越界、链接、大小写及不合法内容',async t=>{
  const f=await setup(t);await f.configure();
  assert.throws(()=>withinLimit('x.md',5*1024**2));
  assert.throws(()=>withinLimit('x.zip',129*1024**2));
  assert.match(issue({code:'ENOSPC'}).message,/磁盘空间/);
  for(const paths of [['目录/A.md','目录/a.md'],['Folder/x.md','folder/y.md'],['a/../p.md'],['CON.md'],['.git/config'],['a:b.md']])assert.throws(()=>checkNames(paths));
  assert.equal(validateBody('空白.canvas',Buffer.from('{}')),false);
  assert.throws(()=>validateBody('x.canvas',Buffer.from('{"nodes":1}')));
  assert.throws(()=>validateBody('x.base',Buffer.from('x: [1,')));
  assert.throws(()=>validateBody(taskInboxPath,Buffer.from('普通笔记'),true));
  await symlink(f.profile,f.file('联接'),'junction');
  assert.ok((await f.request({kind:'preview'})).error);
});
test('T12 T17 损坏基线停止、隔离重建，切换目标后不继承删除依据',async t=>{
  const f=await setup(t);await f.start();
  const state=path.join(f.manager.dir,target(f.manager.config),'state.log');
  await writeFile(state,'damaged');
  assert.match((await f.request({kind:'preview'})).message,/损坏/);
  await f.request({kind:'reset'});assert.ok((await f.preview()).first);await f.apply();
  f.server.files.clear();
  await f.configure({prefix:'其他'});
  await f.request({kind:'mkdir',config:f.manager.config});
  const p=await f.preview();assert.ok(p.first);assert.equal(p.deletes,0);
  assert.throws(()=>cleanConfig({...f.config,endpoint:'https://invalid:unsafe@example.org'}));
  assert.throws(()=>cleanConfig({...f.config,endpoint:'http://example.org'}));
});
test('T18 中断后仅继续未完成项，不重复已成功的写入',async t=>{
  const f=await setup(t);await f.configure();await f.write();await f.write('B','B.md');
  const p=await f.preview();f.server.errors.failAfter=1;
  assert.ok((await f.request({kind:'apply',id:p.id})).error);
  assert.equal(f.server.files.size,1);
  f.server.errors.failAfter=0;
  assert.equal((await f.preview()).changes.length,1);
  await f.apply();assert.equal(f.server.files.size,2);
  assert.equal((await f.preview()).changes.length,0);
});
test('范围隔离、任务标识、排除规则、改名提示、拒绝无条件服务',async t=>{
  const f=await setup(t);await f.configure({notes:false,ignore:'*.zip\n研发/临时\n归档/**'});
  const accept=scope(f.manager.config);
  assert.ok(accept(taskInboxPath,true));assert.ok(!accept(taskInboxPath,false));
  for(const name of ['.git/config','归档/a.txt','普通笔记.md','研发/临时/a.pdf','x.zip','credentials.json','backups/a.csv'])assert.ok(!accept(name),name);
  await mkdir(f.file('DotMorn One 任务'));await f.write(inboxMarker+'\n- [ ] 待办',taskInboxPath);await f.write();
  const plan=await f.preview();assert.deepEqual(plan.changes.map(c=>c.path),[taskInboxPath]);
  f.server.errors.ignoreConditions=true;
  assert.ok((await f.request({kind:'apply',id:plan.id})).error);assert.ok(!f.remote(taskInboxPath));
  const stamp={hash:hash('a'),stamp:'x',tag:'"a"',size:1,managed:false};
  const base:Index=new Map([['old.md',stamp]]);
  const diff=difference(base,new Map([['new.md',stamp]]),base);
  assert.equal(diff.changes.find(c=>c.kind==='removeRemote')?.renamed,'new.md');
});
test('写前备份空间不足时停止，原版本与远端保持不变',async t=>{
  const f=await setup(t);await f.start();f.server.put('A.md','新版');
  const p=await f.preview();
  t.mock.method(f.runtime.history,'capture',async()=>{throw Object.assign(Error('full'),{code:'ENOSPC'})});
  const denied=await f.request({kind:'apply',id:p.id});
  assert.ok(denied.error&&denied.blocked);
  assert.match(denied.message,/磁盘空间不足/);
  assert.equal(await f.read(),'原文');assert.equal(f.remote(),'新版');
});
test('手动批准远端删除前先归档，未批准时远端保留',async t=>{
  const f=await setup(t);await f.start();await unlink(f.file());
  const p=await f.preview();
  assert.equal(p.changes[0].kind,'removeRemote');
  assert.ok((await f.request({kind:'apply',id:p.id})).error);assert.equal(f.remote(),'原文');
  await f.preview();await f.apply({approveRisk:true,approveDeletes:true});assert.equal(f.remote(),undefined);
  const result=await f.runtime.history.action({kind:'list'});
  assert.ok(result.info.list.find(r=>r.reason.includes('远端版本')&&r.files[0].hash===hash('原文')));
});
test('图片冲突可对比，手动改动收件箱标记会被阻止，空文件不误判为缺失',async t=>{
  const f=await setup(t);await f.configure();
  await f.write('','零字节.md');await f.write('local','记录.png');f.server.put('记录.png','remote');
  const p=await f.preview();
  const r=await f.request({kind:'compare',id:p.id,path:'记录.png'});
  assert.equal(r.comparison?.image,true);assert.match(r.comparison!.local!,/^data:image\/png;base64,/);
  await f.apply({decisions:{'记录.png':{choice:'remote'}}});
  assert.equal(f.remote('零字节.md'),'');assert.equal(await f.read('记录.png'),'remote');
  await mkdir(f.file('DotMorn One 任务'));await f.write(inboxMarker+'\n- [ ] 完成',taskInboxPath);
  f.server.put(taskInboxPath,'普通笔记');
  const error=await f.request({kind:'preview'});assert.ok(error.error);assert.match(error.message,/任务标记/);
});

test('Git 使用本机裸仓库，自动提交仅包含范围内变更，手动暂存与删除保持原样',async t=>{
  const f=await setup(t,'git');
  const git=(...args:string[])=>execFileSync('git',['-C',f.root,...args],{encoding:'utf8',windowsHide:true,stdio:'pipe'}).trim();
  const bare=path.join(f.tmp,'remote.git');
  git('init','--bare',bare);git('init','-b','main');
  git('config','user.email','test@invalid.example');git('config','user.name','DotMorn One Test');
  await f.write();git('add','A.md');git('commit','-m','init');git('remote','add','origin',bare);git('push','-u','origin','main');
  await f.configure({autoCommit:true});await f.write('新内容');
  const r=await f.request({kind:'preview'});assert.ok(!r.error,r.message);
  assert.match(git('log','-1','--format=%s'),/DotMorn One 同步 \d{4}-\d{2}-\d{2}/);
  assert.equal(git('show','origin/main:A.md'),'新内容');
  await f.write('手工暂存');git('add','A.md');await f.write('继续编辑');
  assert.ok((await f.request({kind:'preview'})).error);assert.equal(git('show',':A.md'),'手工暂存');
  git('restore','--staged','A.md');await unlink(f.file());
  assert.ok((await f.request({kind:'preview'})).error);assert.equal(git('show','origin/main:A.md'),'新内容');
});

test('扩展附件需明确选择，超限不会触发远端删除或阻塞正常笔记',async t=>{
 const f=await setup(t);
 await f.write('原文件','会议.mp4');await f.start();
 assert.equal(f.remote('会议.mp4'),undefined);
 await f.configure({extendedAssets:true});
 assert.equal((await f.preview()).first,true);
 await f.apply();assert.equal(f.remote('会议.mp4'),'原文件');
 const {truncate}=await import('node:fs/promises');
 await truncate(f.file('会议.mp4'),129*1024**2);await f.write('新内容');
 const p=await f.preview();assert.deepEqual(p.oversize,['会议.mp4']);
 assert.ok(!p.changes.some(c=>c.path==='会议.mp4'));
 await f.apply();assert.equal(f.remote('会议.mp4'),'原文件');assert.equal(f.remote(),'新内容');
});
