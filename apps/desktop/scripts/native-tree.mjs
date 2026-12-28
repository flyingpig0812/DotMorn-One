import {native} from './native-harness.mjs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {eventually} from './eventually.mjs';

const group=n=>'文件夹'+String(n).padStart(3,'0');
const note=(f,n)=>group(f)+'/笔记'+String(f*100+n).padStart(5,'0')+'.md';
const leaf=note(39,99);

await native(async({p,invoke,root})=>{
  p.setDefaultTimeout(15000);
  const tree=p.locator('.file-window');
  const row=k=>tree.locator('[data-item="'+k+'"]');
  const scroller=p.locator('.file-scroll').first();
  const count=async()=>tree.locator('.file-row').count();
  await eventually(p,async()=>{
    const j=await window.__TAURI_INTERNALS__.invoke('library_command',{request:{op:'jobs',args:['',Number.MAX_SAFE_INTEGER]}});
    return j?.job.state==='已完成' && j.job.total===4000;
  },undefined,{timeout:90000,polling:200});
  assert.equal((await invoke('library:jobs','',Number.MAX_SAFE_INTEGER)).job.failures,0);
  await row(group(0)).waitFor();
  await row(leaf).waitFor();
  assert.ok((await count())<150,'too many rows mounted');
  await row(group(0)).click();
  await row(note(0,0)).waitFor({state:'detached'});
  await row(group(0)).click();
  await row(note(0,0)).waitFor();
  await row(note(0,0)).focus();
  await p.keyboard.press('End');
  await p.waitForFunction(k=>document.activeElement?.dataset.item===k,leaf);
  await row(note(39,95)).waitFor();
  assert.ok(await scroller.evaluate(e=>e.scrollTop>90000));
  await p.keyboard.press('ArrowUp');
  await p.waitForFunction(k=>document.activeElement?.dataset.item===k,note(39,98));
  await p.keyboard.press('Home');
  await p.waitForFunction(k=>document.activeElement?.dataset.item===k,group(0));
  await row(note(0,3)).waitFor();

  const reveal=async target=>{
    await p.evaluate(path=>window.dispatchEvent(new CustomEvent('reveal-note',{detail:path})),target);
    await p.waitForFunction(path=>document.activeElement?.dataset.item===path,target);
    await p.waitForFunction(path=>{
      const row=document.querySelector('[data-item="'+CSS.escape(path)+'"]');
      const list=document.querySelector('.file-scroll');
      if(!row||!list)return false;
      const a=row.getBoundingClientRect(),b=list.getBoundingClientRect();
      return a.bottom<=b.bottom+2&&a.top>=b.top-2;
    },target);
  };
  const deep=note(28,57);
  await reveal(deep);
  await p.keyboard.press('F2');
  const rename=tree.getByLabel('重命名');
  await rename.waitFor();
  await rename.fill('不保存');
  await p.keyboard.press('Escape');
  await p.waitForFunction(k=>document.activeElement?.dataset.item===k,deep);
  assert.equal(await readFile(path.join(root,deep),'utf8'),deep);
  await row(deep).click({button:'right'});
  await p.getByRole('menuitem',{name:'重命名',exact:true}).first().waitFor();
  await p.keyboard.press('Escape');
  await row(deep).click({modifiers:['Control']});
  await reveal(note(4,7));
  await row(note(4,7)).click({modifiers:['Control']});
  await p.getByText('已选 2 项',{exact:true}).waitFor();
  await p.getByRole('button',{name:'取消',exact:true}).first().click();
  const search=p.getByRole('searchbox',{name:'筛选文件'});
  await search.fill('笔记02857');
  await row(deep).waitFor();
  await p.waitForFunction(()=>document.querySelectorAll('.file-window .file-row').length===2);
  await row(deep).click();
  await p.locator('.cm-content').filter({hasText:deep}).first().waitFor();
  await search.clear();
  await row(group(0)).waitFor();
  await p.evaluate(()=>document.documentElement.dataset.density='compact');
  await reveal(note(38,13));
  assert.equal(await row(deep).getAttribute('aria-current'),'page');
  const mounted=await count();
  assert.ok(mounted<150,'unbounded DOM after navigation');
  console.log('PASS 4,000 notes, fold, keyboard, deep reveal, rename cancel, context, multi-select, filter, compact layout, mounted',mounted);
},async({root,profile})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  for(let f=0;f<40;f++){
    await mkdir(path.join(root,group(f)));
    await Promise.all(Array.from({length:100},(_,n)=>writeFile(path.join(root,note(f,n)),note(f,n))));
  }
});
