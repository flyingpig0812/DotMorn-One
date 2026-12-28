import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {EditorState} from '@codemirror/state';
import {markdown,markdownLanguage} from '@codemirror/lang-markdown';
import {history,undo} from '@codemirror/commands';
import {applyStyle,insertSnippet} from '../src/renderer/features/editor/format-state.ts';
import {outline,section,staticToc} from '../src/renderer/features/editor/markdown.ts';
import {extractKnowledge} from '../src/shared/markdown-knowledge.ts';
import {Vault} from './reference/main/vault.ts';
import {KnowledgeIndex} from './reference/main/knowledge-index.ts';

function editor(doc:string,anchor=0,head=doc.length){
 const view={state:EditorState.create({doc,selection:{anchor,head},extensions:[history(),markdown({base:markdownLanguage})]}),
 dispatch:(spec:any)=>{view.state=spec.state??view.state.update(spec).state}};
 return view as any;
}
test('嵌套选区、单层取消、清除与撤销',()=>{
 const v=editor('你好');
 for(const style of ['bold','italic','highlight'] as const)applyStyle(v,style);
 assert.equal(v.state.sliceDoc(),'***==你好==***');
 applyStyle(v,'bold');assert.equal(v.state.sliceDoc(),'*==你好==*');
 applyStyle(v,'clear');assert.equal(v.state.sliceDoc(),'你好');
 undo(v);assert.equal(v.state.sliceDoc(),'*==你好==*');
});
test('代码保护与多行任务前缀',()=>{
 const v=editor('`代码`',1,3);applyStyle(v,'bold');assert.equal(v.state.sliceDoc(),'`代码`');
 const w=editor('- [ ] A\n- [x] B');applyStyle(w,'bold');
 assert.equal(w.state.sliceDoc(),'- [ ] **A**\n- [x] **B**');
});
test('目录排除元数据、代码与注释，支持重复标题和块地址',()=>{
 const text='---\n# 属性\n---\n# 文档\n~~~\n# 代码\n~~~\n%%\n# 注释\n%%\n## 计划\n内容 ^block\n## 计划';
 const items=outline(text);
 assert.deepEqual(items.map(h=>h.id),['文档','计划','计划-1']);
 assert.ok(staticToc(items).includes('-1)'));
 assert.equal(section(text,'计划'),'## 计划\n内容 ^block');
 assert.equal(section(text,'^block'),'内容 ');
 const v=editor('[TOC]\n\n# A',0,0);insertSnippet(v,'staticToc');
 assert.equal(v.state.sliceDoc(),'- [A](#a)\n\n# A');
});
test('CRLF、BOM、注释与嵌入不破坏任务偏移',()=>{
 const source='\ufeff---\r\n- [ ] 属性\r\n---\r\n%%\r\n- [ ] 忽略\r\n%%\r\n![[A]]\r\n\r\n- [ ] 真实';
 const tasks=extractKnowledge(source).tasks;
 assert.equal(tasks.length,1);assert.equal(tasks[0].offset,source.lastIndexOf('[ ]')+1);
});
test('只重读改动文件，重复事件不重复通知',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'dt011-'));
 try{
   const file=path.join(dir,'A.md');await writeFile(file,'- [ ] 原文');
   const vault=await Vault.open(dir);let calls=0;
   const index=new KnowledgeIndex(vault,()=>calls++);
   await index.refresh(await vault.list());await Promise.resolve();
   const start=calls;
   await writeFile(file,'- [x] 新内容');await index.refreshFile('A.md');await index.refreshFile('A.md');
   assert.equal(index.tasks()[0].completed,true);assert.equal(calls,start+1);index.close();
 }finally{await rm(dir,{recursive:true,force:true})}
});
