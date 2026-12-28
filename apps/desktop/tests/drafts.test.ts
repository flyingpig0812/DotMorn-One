import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DraftStore} from './reference/main/drafts.ts';
import {Vault} from './reference/main/vault.ts';
import {readSaveSettings,writeSaveSettings} from './reference/main/save-settings.ts';
import {recoverBatch,saveReason,defaultSaves,type DraftInput} from '../src/shared/drafts.ts';

async function sample(t:TestContext) {
  const temp=await fs.mkdtemp(path.join(tmpdir(),'mynode-drafts-'));
  t.after(()=>fs.rm(temp,{recursive:true,force:true,maxRetries:4}));
  const profile=path.join(temp,'profile'),root=path.join(temp,'library');
  await fs.mkdir(profile);await fs.mkdir(path.join(root,'技术'),{recursive:true});
  const file=path.join(root,'技术','查询.md');
  await fs.writeFile(file,'原文\n');
  const vault=await Vault.open(root);
  const store=new DraftStore(vault,profile);
  const entry:DraftInput={documentId:randomUUID(),sequence:1,path:'技术/查询.md',content:'草稿\n',windowId:'main',
    cursor:2,anchor:1,baseRevision:(await vault.read('技术/查询.md'))!.revision};
  return {store,entry,profile,root,temp,file,vault,folder:path.join(profile,'drafts',store.vaultId)};
}

test('profiles, vault roots and simultaneous editors are isolated, stale writes and acks rejected',async t=>{
  const {store,entry,profile,root,temp,folder}=await sample(t);
  await store.put(entry);const next={...entry,sequence:2,content:'更新了'};
  await store.put(next);await assert.rejects(store.put(entry),/旧写入/);
  await store.clear(entry);assert.equal((await store.preview(next)).draft.cursor,2);
  await assert.rejects(store.resolve(entry,'discard'),/重新查看/);
  const peer={...entry,documentId:randomUUID(),windowId:'split'};await store.put(peer);
  assert.equal((await store.list()).items.length,2);
  assert.deepEqual(await fs.readdir(root),['技术']);assert.equal((await fs.readdir(folder)).length,2);
  const other=path.join(temp,'second');await fs.mkdir(other);
  const second=new DraftStore(await Vault.open(other),profile);
  assert.equal((await second.list()).items.length,0);await second.clear(next);
  await store.clear(next);assert.equal((await store.list()).items[0].documentId,peer.documentId);
  await store.resolve(peer,'discard');assert.equal((await store.list()).items.length,0);
});

test('recovery rechecks disk and generates independent copies without overwriting external edits or missing files',async t=>{
  const {store,entry,file,vault}=await sample(t);await store.put(entry);
  assert.equal((await store.list()).items[0].state,'ready');
  await fs.writeFile(file,'外部修改');
  assert.equal((await store.list()).items[0].state,'changed');
  await assert.rejects(store.resolve(entry,'restore'),/保留草稿/);
  const {target}=await store.resolve(entry,'copy');
  assert.equal((await vault.read(target))?.text,entry.content);
  assert.equal(await fs.readFile(file,'utf8'),'外部修改');
  await store.put(entry);await fs.unlink(file);
  assert.equal((await store.list()).items[0].state,'missing');
  await assert.rejects(store.resolve(entry,'restore'),/保留草稿/);
  assert.equal((await store.list()).items.length,1);
});

test('folder move, trash, name reuse and restoring under a new name follow the original trash id',async t=>{
  const {root,entry,store}=await sample(t);await store.put(entry);
  await fs.rename(path.join(root,'技术'),path.join(root,'文章'));await store.relocate('技术','文章');
  const renamed=(await store.list()).items[0];assert.equal(renamed.path,'文章/查询.md');
  await assert.rejects(store.preview(entry),/已更新/);
  const trashId=randomUUID();await store.relocate('文章','文章',trashId);
  const parked=(await store.list()).items[0];assert.equal(parked.state,'trash');
  await store.clear(parked);await assert.rejects(store.resolve(parked,'restore'),/回收站/);
  await store.relocate('','不相关',undefined,randomUUID());assert.equal((await store.list()).items[0].state,'trash');
  await fs.rename(path.join(root,'文章'),path.join(root,'恢复'));
  await store.relocate('','恢复',undefined,trashId);
  const restored=(await store.list()).items[0];assert.equal(restored.path,'恢复/查询.md');
  await store.resolve(restored,'restore');
  assert.equal(await fs.readFile(path.join(root,'恢复/查询.md'),'utf8'),entry.content);
  assert.equal((await store.list()).items.length,0);
});

test('damaged drafts are retained, invalid paths and in-vault storage are rejected',async t=>{
  const {store,entry,folder,vault,root}=await sample(t);
  await store.put(entry);const broken=path.join(folder,randomUUID()+'.json');
  await fs.writeFile(broken,'{broken');
  assert.equal((await store.list()).damaged,1);assert.equal((await store.list()).items.length,1);
  await assert.rejects(store.put({...entry,path:'../outside.md'}));
  await assert.rejects(store.put({...entry,documentId:'../outside'}));
  await assert.rejects(store.put({...entry,cursor:100}));
  await assert.rejects(new DraftStore(vault,root).put(entry),/笔记库之外/);
  assert.equal(await fs.readFile(broken,'utf8'),'{broken');
});

test('settings defaults, valid intervals, invalid input and damaged preferences',async t=>{
  const {profile}=await sample(t);
  assert.deepEqual(await readSaveSettings(profile),defaultSaves);
  for(const seconds of [1,3,5,10,30] as const){
    const changed={...defaultSaves,automatic:false,seconds};
    await writeSaveSettings(profile,changed);assert.deepEqual(await readSaveSettings(profile),changed);
  }
  await assert.rejects(writeSaveSettings(profile,{...defaultSaves,seconds:0 as 1}),/无效/);
  await fs.writeFile(path.join(profile,'save-settings.json'),'{');
  await assert.rejects(readSaveSettings(profile),/暂停自动保存/);
});

test('automatic history only merges an unbroken 60s chain. Manual saves, external edits and time split snapshots',async t=>{
  const {vault,entry,file}=await sample(t);
  t.mock.timers.enable({apis:['Date'],now:1000});
  const reasons:string[]=[];vault.snapshot=async reason=>{reasons.push(reason)};
  async function save(text:string,automatic=true){
    const disk=await vault.read(entry.path);
    assert.ok((await vault.save(entry.path,text,disk!.revision,automatic)).ok);
  }
  await save('one');await save('two');await save('three',false);await save('four');
  await fs.writeFile(file,'changed');await save('five');t.mock.timers.tick(60001);await save('six');
  assert.deepEqual(reasons,['自动保存','保存','自动保存','自动保存','自动保存']);
});

test('draft storage write failure keeps last complete revision, read-only files keep drafts',async t=>{
  const {store,entry,file}=await sample(t);await store.put(entry);
  const failure=t.mock.method(fs,'rename',async()=>{throw Object.assign(Error('ENOSPC'),{code:'ENOSPC'})});
  try{await assert.rejects(store.put({...entry,sequence:2,content:'下一版'}),/ENOSPC/)}finally{failure.mock.restore()}
  assert.equal((await store.preview(entry)).draft.content,entry.content);
  await fs.chmod(file,0o444);
  try{await assert.rejects(store.resolve(entry,'restore'),/只读/)}finally{await fs.chmod(file,0o644)}
  assert.equal((await store.list()).items.length,1);
});
for(const action of ['copy','restore'] as const) test('写入后清理失败，重启后仅核对与清理 '+action,async t=>{
  const {store,entry,folder,root,vault,profile}=await sample(t);
  await store.put(entry);
  const unlink=fs.unlink;
  const stop=t.mock.method(fs,'unlink',async (file:string)=>{
    if(path.basename(file)===entry.documentId+'.json' && path.basename(path.dirname(file))===store.vaultId)throw Error('EBUSY');
    return unlink(file);
  });
  const result=await store.resolve(entry,action);
  assert.equal(result.status,'cleanup');
  stop.mock.restore();
  const again=new DraftStore(vault,profile);
  const list=await again.list(),target=result.target;
  assert.equal(list.items[0].state,'cleanup');
  assert.equal(list.items[0].target,target);
  assert.ok(list.items[0].bytes>0 && list.usage?.latest);
  assert.equal(list.usage?.bytes,(await fs.stat(path.join(folder,entry.documentId+'.json'))).size);
  const before=await fs.readdir(root);
  const create=t.mock.method(vault,'create'),save=t.mock.method(vault,'save');
  await again.clear(entry);
  await assert.rejects(again.put({...entry,sequence:2}),/拒绝/);
  assert.equal((await again.resolve(entry,action)).target,target);
  assert.equal(create.mock.callCount()+save.mock.callCount(),0);
  assert.deepEqual(await fs.readdir(root),before);
  assert.equal((await again.list()).items.length,0);
});

test('恢复中断后，未确认的目标禁止二次写入，人工核对后可保留草稿',async t=>{
  const {store,entry,folder,root,vault,profile}=await sample(t);
  await store.put(entry);
  const pathToDraft=path.join(folder,entry.documentId+'.json');
  const draft=JSON.parse(await fs.readFile(pathToDraft,'utf8'));
  const created=await vault.create('副本',entry.content);
  draft.receipt={action:'copy',target:created.path,revision:created.note.revision,phase:'writing'};
  await fs.writeFile(pathToDraft,JSON.stringify(draft));
  const again=new DraftStore(vault,profile);
  assert.equal((await again.list()).items[0].state,'cleanup');
  await fs.writeFile(path.join(root,created.path),'被外部改写');
  assert.equal((await again.list()).items[0].state,'review');
  assert.equal((await again.resolve(entry,'cleanup')).status,'review');
  assert.equal((await again.resolve(entry,'copy')).status,'review');
  assert.equal((await again.preview(entry)).disk?.text,'被外部改写');
  await again.resolve(entry,'reset');
  await assert.rejects(again.preview(entry),/草稿已更新/);
  assert.equal((await again.list()).items[0].state,'ready');
  assert.equal((await vault.read(created.path))?.text,'被外部改写');
});

test('三份草稿第二份只读时停止，修复后只重试余下两份',async t=>{
  const {store,entry,root,vault}=await sample(t);
  for(const name of ['一','二','三']){
    const created=await vault.create(name,'原文');
    await store.put({...entry,documentId:randomUUID(),path:created.path,baseRevision:created.note.revision});
  }
  const list=(await store.list()).items.sort((a,b)=>a.path.localeCompare(b.path));
  const file=path.join(root,list[1].path);
  await fs.chmod(file,0o444);
  try{
    const rows=await recoverBatch(list,i=>store.resolve(i,'restore'));
    assert.deepEqual(rows.map(i=>i.status),['done','failed','skipped']);
    assert.match(rows[1].reason!,/只读/);
    assert.equal((await vault.read(list[2].path))?.text,'原文');
  }finally{await fs.chmod(file,0o644)}
  const remaining=(await store.list()).items;
  assert.equal(remaining.length,2);
  assert.ok((await recoverBatch(remaining,i=>store.resolve(i,'restore'))).every(r=>r.status==='done'));
  assert.equal((await store.list()).items.length,0);
  for(const item of list)assert.equal((await vault.read(item.path))?.text,entry.content);
  assert.match(saveReason('ENOSPC'),/空间/);assert.match(saveReason('EPERM'),/权限/);
  assert.match(saveReason('EBUSY'),/占用/);
});
