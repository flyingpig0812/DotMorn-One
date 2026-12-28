import test from 'node:test';
import assert from 'node:assert/strict';
import {KnowledgeIndex,parse} from './reference/main/knowledge-index.ts';
import {attach} from '../src/shared/background.ts';
import {cachePath} from './reference/main/index-cache.ts';
import type {Entry} from '../src/shared/contracts.ts';
import type {Vault} from './reference/main/vault.ts';
const note=(p:string,text:string)=>parse(p,{text,revision:text});
const make=()=>new KnowledgeIndex({root:'A'} as Vault);
test('迟到的扫描不得覆盖保存、删除、移动或新增',()=>{
  const i=make();i.begin();
  i.record('a.md',{text:'新内容',revision:'2'});
  i.remove('b.md');i.record('c.md',{text:'移动',revision:'3'});
  i.append([note('a.md','旧内容'),note('b.md','旧内容')]);
  i.finish(new Set(['a.md','b.md']),0);
  assert.equal(i.query('旧内容','','全部','',10).total,0);
  assert.equal(i.query('新内容','','全部','',10).total,1);
  assert.equal(i.query('移动','','全部','',10).total,1);
  assert.equal(i.state().indexing,false);
});
test('部分结果、取消、重建以及过期工作区消息',()=>{
  const i=make();i.begin();i.append([note('t.md','数据库 C# SQL Server')]);
  assert.equal(i.state().indexing,true);
  assert.equal(i.query('C#','','正文','',1).total,1);
  assert.equal(i.query('数据库','','全部','',1,()=>true).total,0);
  i.abandon();i.append([note('bad.md','过期')]);
  assert.equal(i.search('过期','').length,0);
  i.begin();i.finish(new Set(),0);assert.equal(i.search('数据库','').length,0);
  i.close();i.append([note('b.md','迟到')]);assert.equal(i.search('迟到','').length,0);
});
test('分批挂接父子目录，拒绝未知父目录，索引按库隔离',()=>{
  const tree:Entry[]=[],map=new Map<string,Entry[]>();
  attach(tree,[{parent:'',items:[{name:'A',path:'A',children:[]}]}],map);
  attach(tree,[{parent:'A',items:[{name:'A',path:'A/A.md'}]}],map);
  assert.equal(tree[0].children?.[0].path,'A/A.md');
  assert.throws(()=>attach(tree,[{parent:'B',items:[]}],map));
  assert.notEqual(cachePath('profile','A'),cachePath('profile','B'));
});
