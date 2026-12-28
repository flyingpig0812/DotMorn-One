import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Session,type SaveState} from '../src/mobile/session.ts';
import type {DesktopApi} from '../src/shared/contracts.ts';

function setup(save:DesktopApi['save']){
  const drafts=new Map<string,string>();
  const states:SaveState[]=[];
  const session=new Session({
    save,writeDraft:async(_,draft)=>{drafts.set(draft.documentId,draft.content)},
    clearDraft:async(_,key)=>{drafts.delete(key.documentId)}
  },'library',{path:'草稿.md',note:{text:'original',revision:'r0'}},state=>states.push(state));
  return {session,states,drafts};
}

test('mobile: edits arriving in flight use the new revision and never drop the last edit',async()=>{
  const calls:string[][]=[];
  let started!:()=>void,release!:()=>void;
  const entered=new Promise<void>(ok=>{started=ok});
  const finished=new Promise<void>(ok=>{release=ok});
  const {session,states,drafts}=setup(async(_,text,revision)=>{
    calls.push([text,revision]);
    if(calls.length===1){started();await finished}
    return {ok:true,note:{text,revision:'r'+calls.length}};
  });
  session.change('输入中',1,true);
  const first=session.flush(true);
  await entered;
  assert.deepEqual([...drafts.values()],['输入中']);
  session.change('输入完成 🐈',5);
  const second=session.flush();
  release();
  await Promise.all([first,second]);
  assert.deepEqual(calls,[['输入中','r0'],['输入完成 🐈','r1']]);
  assert.equal(drafts.size,0);
  assert.equal(states.at(-1),'已保存');
  session.dispose();
});

test('mobile: external conflict preserves draft, refuses further writes and supports copy',async()=>{
  let attempts=0;
  const {session,states,drafts}=setup(async()=>{attempts++;return {ok:false,current:null}});
  session.change('ABC',3);
  await assert.rejects(session.flush(),/另存/);
  session.change('ABCDEF',6);
  await assert.rejects(session.flush(),/另存/);
  assert.equal(attempts,1);
  assert.equal(states.at(-1),'内容冲突');
  assert.deepEqual([...drafts.values()],['ABCDEF']);
  await session.copied();
  assert.equal(drafts.size,0);
  session.dispose();
});

test('mobile: background snapshot and storage failure retain a recoverable draft',async()=>{
  const {session,drafts}=setup(async()=>{throw Error('磁盘空间不足')});
  session.change('# 故障恢复',4,true);
  await session.snapshot();
  await assert.rejects(session.flush(),/磁盘空间不足/);
  assert.equal(drafts.size,1);
  session.change('original',0);
  await session.flush();
  assert.equal(drafts.size,0);
  session.dispose();
});
