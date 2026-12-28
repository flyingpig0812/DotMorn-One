import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {AutoSave, type SavePort, type Editing} from '../src/renderer/features/editor/auto-save.ts';
import {defaultSaves, type DraftInput, type DraftKey} from '../src/shared/drafts.ts';

function setup(t:TestContext) {
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
  const written:DraftInput[]=[],saved:Editing[]=[],cleared:DraftKey[]=[],warnings:string[]=[];
  const port:SavePort={
    api:{writeDraft:async(_,v)=>{written.push(v)},clearDraft:async(_,v)=>{cleared.push(v)}},
    save:async d=>{saved.push(d);return true},blocked:()=>false,selection:()=>({anchor:0,cursor:1}),
    changed(){},warn(message){warnings.push(message)},
  };
  const auto=new AutoSave(port);
  const d:Editing={key:'1',root:'vault',windowId:'main',path:'a.md',revision:'A',text:'a',dirty:true,conflict:false};
  const wait=async(ms:number)=>{t.mock.timers.tick(ms);await auto.settled()};
  t.after(()=>auto.dispose());
  return {auto,port,written,saved,cleared,warnings,d,wait};
}

test('draft after 500ms, commit after the latest idle period, no duplicate after manual acknowledgement',async t=>{
  const {auto,written,saved,cleared,d,wait}=setup(t);
  auto.sync([d],defaultSaves);
  await wait(499);assert.equal(written.length,0);
  await wait(1);assert.equal(written[0].content,'a');assert.equal(written[0].cursor,1);
  assert.match(auto.status('1','未保存'),/草稿已保护/);
  auto.sync([{...d,text:'ab'}],defaultSaves);
  await wait(2999);assert.equal(saved.length,0);
  await wait(1);assert.equal(saved[0].text,'ab');
  auto.saved('1','ab');await wait(5000);
  assert.equal(cleared[0].sequence,2);assert.equal(saved.length,1);
  auto.sync([{...d,text:'abc'}],defaultSaves);
  await wait(600);auto.saved('1','abc');await wait(3001);
  assert.equal(cleared[1].sequence,3);assert.equal(saved.length,1);
});

test('continuous input is protected within 2s and saved at 30s',async t=>{
  const {auto,written,saved,d,wait}=setup(t);
  for(let i=0;i<75;i++){
    auto.sync([{...d,text:'a'+i}],defaultSaves);
    await wait(400);
    if(i===4)assert.equal(written[0].content,'a4');
    if(i<74)assert.equal(saved.length,0);
  }
  assert.equal(saved[0].text,'a74');assert.equal(written.length,15);
});

test('IME, disabled preferences, switching libraries and separate writers cancel or defer timers',async t=>{
  const {auto,port,written,saved,d,wait}=setup(t);
  port.blocked=doc=>doc.windowId==='main';
  auto.sync([d,{...d,key:'2',windowId:'split',path:'b.md'}],{...defaultSaves,seconds:1});
  await wait(1200);assert.deepEqual(saved.map(i=>i.path),['b.md']);assert.equal(written.length,1);
  port.blocked=()=>false;await wait(130);assert.equal(written.length,2);assert.equal(saved.length,2);
  auto.sync([{...d,text:'next'}],{...defaultSaves,automatic:false});
  await wait(1100);assert.equal(written.length,3);
  auto.sync([{...d,text:'again'}],{...defaultSaves,protect:false});
  await wait(550);auto.sync([{...d,root:'second',dirty:false}],defaultSaves);
  await wait(30000);assert.equal(written.length,3);assert.equal(saved.length,2);
});

test('a late save cannot remove newer edits even if the disk baseline changed',async t=>{
  const {auto,port,written,cleared,d,wait}=setup(t);
  let complete!:(ok:boolean)=>void;
  const deferred=new Promise<boolean>(resolve=>{complete=resolve});
  port.save=()=>deferred;
  auto.sync([d],defaultSaves);await wait(500);
  t.mock.timers.tick(2500);assert.ok(auto.pending);
  auto.sync([{...d,text:'new'}],defaultSaves);
  auto.saved('1',d.text);complete(false);await auto.settled();
  auto.sync([{...d,text:'new',revision:'B'}],defaultSaves);
  await wait(500);
  assert.equal(written.at(-1)?.content,'new');assert.equal(written.at(-1)?.baseRevision,'B');
  assert.equal(cleared.length,0);auto.forget('1');await wait(0);
  assert.equal(cleared[0].sequence,3);
});

test('loaded drafts, historical previews and conflicts wait for a decision',async t=>{
  const {auto,written,saved,cleared,d,wait}=setup(t);
  const recovered={documentId:crypto.randomUUID(),sequence:7};
  auto.sync([{...d,recovered},{...d,key:'2',manualOnly:true},{...d,key:'3',conflict:true}],defaultSaves);
  await wait(60000);assert.equal(saved.length,0);assert.equal(written.length,2);
  assert.match(auto.status('1','未保存'),/手动保存/);
  auto.saved('1',d.text);await wait(0);assert.deepEqual(cleared[0],recovered);
});

test('storage failures remain visible when status is hidden, no retry storm',async t=>{
  const {auto,port,d,wait,warnings}=setup(t);
  let attempts=0;
  port.save=async()=>{attempts++;return false};
  port.api.writeDraft=async()=>{throw Error('ENOSPC')};
  port.api.clearDraft=async()=>{throw Error('EPERM')};
  auto.sync([d],{...defaultSaves,showStatus:false});
  await wait(500);assert.match(auto.status('1','未保存'),/草稿写入失败/);
  await wait(3000);assert.match(auto.status('1','保存失败'),/立即另存/);
  await wait(60000);assert.equal(attempts,1);
  auto.saved('1',d.text);await wait(0);assert.equal(warnings.length,1);
});
