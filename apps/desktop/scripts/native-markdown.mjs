import {until} from './save-fixture.mjs';
import {native} from './native-harness.mjs';
import {showcase,verifyMarkdown} from './markdown-parity.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';

await native(async({p,root})=>{
  const file=name=>path.join(root,name+'.md');
  const button=(name,scope=p)=>scope.getByRole('button',{name,exact:true});
  const note=name=>button(name,p.getByRole('navigation',{name:'笔记',exact:true}));
  await note('数据库脚本').click();
  await p.locator('.cm-line').filter({hasText:'SELECT 42'}).click();
  const select=p.getByLabel('代码语言',{exact:true});
  assert.equal(await select.inputValue(),'mysql');
  await select.selectOption('tsql');
  await p.keyboard.press('Control+s');
  const read=name=>readFile(file(name),'utf8');
  assert.equal(await select.inputValue(),'tsql');
  await until(async()=>(await read('数据库脚本')).includes('~~~tsql'),'保存 SQL Server 代码块');
  await note('查询优化').click();
  const sql=await read('数据库脚本');
  assert.match(sql,/~~~tsql\r?\nSELECT 42;/);
  await verifyMarkdown({file,button,note,read},p);
},async({root,profile})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'数据库脚本.md'),'# SQL\n\n~~~mysql\nSELECT 42;\n~~~\n');
  for(const name of ['读书笔记','发布流程'])await writeFile(path.join(root,name+'.md'),'# '+name+'\n原文检查\n');
  await writeFile(path.join(root,'查询优化.md'),await showcase());
});
console.log('PASS: native SQL dialects, preview, formulas, Mermaid, task updates');
