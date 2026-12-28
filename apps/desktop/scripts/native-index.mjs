import {native} from './native-harness.mjs';
import {readFile,writeFile,mkdir,unlink,rmdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

const original='# 功能测试\n\n全局搜索 #测试\n';
await native(async({p,root,invoke})=>{
  const progress=async()=>await invoke('library:jobs','',Number.MAX_SAFE_INTEGER);
  for(let i=0;i<150&&(await progress())?.job?.state!=='已完成';i++)await delay(100);
  const {job}=await progress();
  assert.equal(job.total,1001);assert.equal(job.state,'已完成');assert.equal(job.storage,'SQLite FTS5');
  assert.equal((await invoke('work:query','全局搜索','测试','正文','知识',5)).total,1);
  assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').some(e=>/\/editor-[^/]+\.js/.test(e.name))),false,'CodeMirror loaded before opening a note');
  const dialog=p.getByRole('dialog',{name:'搜索笔记'});
  await p.keyboard.press('Control+p');
  const field=dialog.getByLabel('搜索词');
  await field.fill('全局搜索');
  await dialog.getByText('功能测试',{exact:true}).first().waitFor();
  // Repeated Enter and IME confirmation must not open a note. Issue two
  // requests and close synchronously so the IPC response arrives too late.
  assert.equal(await p.evaluate(()=>window.__DOTMORN_NAV_TRACE__),undefined);
  await field.evaluate(input=>{
    window.__DOTMORN_NAV_TRACE__=[];
    const enter=opts=>input.dispatchEvent(new KeyboardEvent('keydown',{
      bubbles:true,cancelable:true,key:'Enter',code:'Enter',...opts,
    }));
    enter({repeat:true});
    enter({isComposing:true});
    enter({});
    enter({});
    document.querySelector('[aria-label="关闭搜索"]').click();
  });
  const trace=()=>p.evaluate(()=>window.__DOTMORN_NAV_TRACE__);
  await p.waitForFunction(()=>window.__DOTMORN_NAV_TRACE__.some(e=>e.kind==='stale'));
  assert.deepEqual((await trace()).map(e=>e.kind),['duplicate','composition','request','duplicate','stale']);
  assert.equal(await p.locator('.cm-content').count(),0);
  await p.keyboard.press('Control+p');
  await field.fill('全局搜索');
  await dialog.getByText('功能测试',{exact:true}).first().waitFor();
  // A held physical Enter starts in the dialog and repeats in CodeMirror.
  // The second down is sent only after the search field has been destroyed.
  await field.focus();
  await p.keyboard.down('Enter');
  try {
    await p.locator('.cm-activeLine').filter({hasText:'全局搜索'}).first().waitFor();
    await p.keyboard.down('Enter');
  } finally {
    await p.keyboard.up('Enter');
  }
  const held = await trace();
  assert.equal(held.at(-1)?.kind,'duplicate',JSON.stringify(held));
  assert.ok(await p.locator('.note-save').first().isDisabled(),JSON.stringify(held));
  const d=path.join(root,'新增目录');
  await mkdir(d);await writeFile(path.join(d,'监听.md'),'全文检索更新');
  await p.getByText('新增目录',{exact:true}).first().waitFor();
  for(let i=0;i<80&&!(await invoke('work:query','检索更新','','正文','',1)).total;i++)await delay(100);
  assert.equal((await invoke('work:query','检索更新','','正文','',1)).total,1);
  await unlink(path.join(d,'监听.md'));await rmdir(d);
  await p.getByText('新增目录',{exact:true}).first().waitFor({state:'hidden'});
  for(let i=0;i<80&&(await invoke('work:query','检索更新','','正文','',1)).total;i++)await delay(100);
  assert.equal((await invoke('work:query','检索更新','','正文','',1)).total,0);
  assert.equal(await readFile(path.join(root,'知识','功能测试.md'),'utf8'),original,'Search or a watcher rewrote the note');
  assert.ok(await p.locator('.cm-activeLine').filter({hasText:'全局搜索 #测试'}).first().isVisible(),'Search navigation changed the highlighted line');
  const save=p.locator('.note-save').first();
  const events=await trace();
  const diagnostic=JSON.stringify(events);
  assert.equal(events.filter(e=>e.kind==='select'&&!e.changed).length,1,diagnostic);
  assert.ok(!events.some(e=>e.kind==='edit'||e.dirty),diagnostic);
  assert.ok(!/功能测试|全局搜索|知识/.test(diagnostic),'navigation diagnostics included note data');
  assert.ok(await save.isDisabled(),'Search navigation left an unsaved edit '+diagnostic);
  await p.locator('.cm-content').first().focus();
  await p.keyboard.press('Control+End');
  await p.keyboard.insertText('实际输入');
  await p.locator('.note-save:enabled').first().waitFor();
  assert.ok((await trace()).some(e=>e.kind==='draft'&&e.dirty));
  await p.keyboard.press('Control+z');
  await p.locator('.note-save:disabled').first().waitFor();
  assert.equal(await readFile(path.join(root,'知识','功能测试.md'),'utf8'),original);
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('保存验证');
  await p.locator('.note-save:enabled').first().waitFor();
  await p.keyboard.press('Control+s');
  await p.getByText('已保存到本地',{exact:true}).first().waitFor();
  assert.ok(await save.isDisabled());
  assert.equal(await readFile(path.join(root,'知识','功能测试.md'),'utf8'),original+'\n保存验证');
},async({profile,root})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  const dir=path.join(root,'知识');await mkdir(dir);
  await writeFile(path.join(dir,'功能测试.md'),original);
  for(let i=0;i<10;i++){
    const dir=path.join(root,'样本'+i);await mkdir(dir);
    await Promise.all(Array.from({length:100},(_,n)=>writeFile(path.join(dir,n+'.md'),'笔记 '+n)));
  }
});
console.log('PASS: WebView2 1,001 notes, live search navigation, watched directory creation/removal');
