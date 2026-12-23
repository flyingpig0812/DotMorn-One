import assert from 'node:assert/strict';
import test from 'node:test';
import {compareLines} from '../src/shared/line-diff.ts';
import {distinctTasks,taskContext} from '../src/shared/task-context.ts';
import type {TaskItem} from '../src/shared/contracts.ts';

test('本地历史按历史到当前方向配对，保留首尾、空行、重复行、中文和 CRLF',()=>{
  for(const [history,current] of [
    ['开头\n甲\n甲\n丙\n','新开头\n甲\n丙\n尾部'],
    ['a\r\nb\r\n','a\nb\n'],['',''],['A\nB\nC','C'],['A','A\nB\nC'],
    ['甲\n乙\n丙\n丁','一\n乙\n三\n丁']
  ]){
    const rows=compareLines(history,current)!;
    assert.equal(rows.filter(r=>r.oldLine).map(r=>r.oldText).join('\n'),history);
    assert.equal(rows.filter(r=>r.newLine).map(r=>r.newText).join('\n'),current);
    assert.equal(rows.some(r=>r.group!==0),history!==current);
  }
  assert.deepEqual(compareLines('a\nb\nc','x\nb\ny')!.map(r=>r.group),[1,0,2]);
  assert.equal(compareLines('a',null)![0].kind,'remove');
  assert.equal(compareLines('a','a\nb')![1].kind,'add');
  assert.equal(compareLines('a','b')![0].kind,'edit');
  assert.equal(compareLines('a\n'.repeat(1800),'b\n'.repeat(1800)),null);
  assert.equal(compareLines('x'.repeat(600001),''),null);
});

test('父子任务按来源、偏移与修订绑定，过滤及同名任务互不干扰',()=>{
  const task=(path:string,offset:number,parent?:number,revision='one')=>({path,offset,parent,revision,text:'同名',completed:false} as TaskItem);
  const a=task('a.md',0),b=task('b.md',0),child=task('b.md',7,0),stale=task('b.md',7,0,'old');
  const context=taskContext([a,b,child,stale,child]);
  assert.equal(context.parentOf(child),b);
  assert.equal(context.parentOf(stale),undefined);
  assert.deepEqual(context.childrenOf(a),[]);
  assert.deepEqual(context.childrenOf(b),[child]);
  assert.deepEqual(distinctTasks([a,b,child,child]),[a,b,child]);
});
