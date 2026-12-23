import test from 'node:test';
import assert from 'node:assert/strict';
import {closedLimit, mergePaneTabs, recentTabs, restorePreferences, sideWidths, validClosed} from '../src/shared/workspace-view.ts';

test('最近关闭过滤失效记录和重复路径，不修改旧历史，二级菜单最多十项', () => {
  const files = new Set(Array.from({length:21},(_,i)=>i+'.md'));
  const history = [
    {path:'失效.md',index:1},{path:'0.md',index:0},
    ...[...files].map((path,index)=>({path,index,group:'batch'})),
  ];
  const before = JSON.stringify(history);
  const valid = validClosed(history,files);
  const {rows,batch} = recentTabs(valid);
  assert.equal(valid.length,closedLimit-1);
  assert.deepEqual(rows.map(t=>t.path),[...files].slice(0,10));
  assert.equal(batch.length,18);
  assert.equal(JSON.stringify(history),before);
});

test('最近批次按原顺序恢复，不把其他批次或失效路径带入',()=>{
  const data = [{path:'a',group:'last',index:3},{path:'b',group:'b',index:7},
    {path:'c',group:'b',index:5},{path:'d',group:'b',index:6},{path:'e',group:'older',index:4}];
  const valid = validClosed(data,new Set(['a','b','c','e']));
  assert.deepEqual(recentTabs(valid).batch.map(t=>t.path),['c','b']);
  assert.deepEqual(recentTabs(validClosed(data,new Set())),{rows:[],batch:[]});
});

test('旧配置默认保留两项恢复行为，侧栏宽度取整、限制范围并容忍旧版缺项',()=>{
  assert.deepEqual(restorePreferences({}),{tabs:true,layout:true});
  assert.deepEqual(restorePreferences({tabs:false}),{tabs:false,layout:true});
  assert.deepEqual(restorePreferences({layout:false}),{tabs:true,layout:false});
  assert.deepEqual(sideWidths(),{});
  assert.deepEqual(sideWidths({left:-1,right:5000}),{left:184,right:420});
  assert.deepEqual(sideWidths({left:245.6,right:NaN}),{left:246});
});

test('禁用分屏恢复时将副编辑组及独立窗口合并到主栏，保留固定项、排除重名和失效项',()=>{
  const files = new Set(['甲.md','乙.base','丙.canvas']);
  const merged = mergePaneTabs([{id:'m',kind:'document',path:'甲.md'}],[
    {paths:['甲.md','丢失.md','乙.base'],pins:['乙.base']},{paths:['乙.base','丙.canvas']}],files);
  assert.deepEqual(merged.map(t=>'path' in t?t.path:''),['乙.base','甲.md','丙.canvas']);
  assert.equal(merged[0].kind,'base');
  assert.equal(merged[0].pinned,true);
  assert.equal(merged[1].id,'m');
});
