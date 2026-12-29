import test from 'node:test';
import assert from 'node:assert/strict';
import {topLevelPicks, treeRows, windowRows} from '../src/shared/tree-window.ts';
import {noteChoices, wikiResolver} from '../src/shared/knowledge.ts';
import type {Entry} from '../src/shared/contracts.ts';

function sample(groups:number,perGroup:number):Entry[] {
  return Array.from({length:groups},(_,f)=>({
    name:'组'+f,path:'组'+f,children:Array.from({length:perGroup},(_,n)=>({
      name:'笔记'+n,path:'组'+f+'/笔记'+n+'.md'
    }))
  }));
}

test('one bounded viewport covers 100k notes across 200 open folders',{skip:process.env.DOTMORN_RUN_100K!=='1'},()=>{
  const entries=sample(200,500);
  const flat=treeRows(entries);
  assert.equal(flat.length,100200);
  const folded=treeRows(entries,new Set(['组0','组199']));
  assert.equal(folded.length,99200);
  assert.equal(folded[1].path,'组1');
  assert.equal(folded.at(-1)?.path,'组199');
  for(const start of [0,127,50001,100137,100199]){
    const parts=windowRows(flat.length,start,start+64,[1,538,1,-1,flat.length,90102]);
    let at=0;
    const mounted:number[]=[];
    for(const row of parts){
      if(typeof row==='number'){
        assert.equal(row,at++);
        mounted.push(row);
      } else {
        assert.equal(row.start,at);
        assert.ok(row.skip>0);
        at+=row.skip;
      }
    }
    assert.equal(at,flat.length);
    assert.ok(mounted.length<=69);
    for (const pos of [0,1,538,90102,start,flat.length-1]) assert.ok(mounted.includes(pos));
  }
  assert.deepEqual(windowRows(0,50,80,[1,3]),[]);
  assert.deepEqual(windowRows(3,20,50,[]),[0,1,2]);
});

test('multi-selection excludes missing paths and only collapses selected ancestors',()=>{
  const rows=treeRows(sample(20,20));
  assert.deepEqual(topLevelPicks(['组1/笔记9.md','组11/笔记9.md','组1','组4/笔记0.md','组1/笔记9.md','丢失'],rows),
    ['组11/笔记9.md','组1','组4/笔记0.md']);
  assert.equal(topLevelPicks(rows.map(r=>r.path),rows).length,20);
});

test('lazy wiki lookup keeps duplicate titles, normalised paths and snapshot boundaries',()=>{
  const entries:Entry[]=[
    {path:'A',name:'A',children:[{path:'A/É.md',name:'É'}]},
    {path:'B',name:'B',children:[{path:'B/é.md',name:'é'},{path:'B/跳过.png',name:'跳过'}]}
  ];
  const notes=noteChoices(entries);
  const resolve=wikiResolver(notes);
  assert.equal(notes.length,2);
  assert.deepEqual(resolve('e\u0301.md'),notes);
  assert.deepEqual(resolve('./A/é.MD'),[notes[0]]);
  assert.deepEqual(resolve('B/É'),[notes[1]]);
  assert.deepEqual(resolve('C/É'),[]);
  assert.equal(wikiResolver(notes.slice(0,1))('é').length,1);
  assert.equal(resolve('é').length,2);
});
