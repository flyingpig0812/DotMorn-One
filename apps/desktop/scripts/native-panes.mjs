import {eventually} from './eventually.mjs';
import {native} from './native-harness.mjs';
import {writeFile,readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
await native(async({p,invoke,root})=>{
 const file=n=>p.locator('[data-item="'+n+'.md"]').first();
 await file('主笔记').click();
 await p.locator('.primary-group .cm-content').waitFor();
 await file('副笔记').click({button:'right'});
 await p.getByRole('menuitem',{name:'在右侧打开'}).click();
 const split=p.locator('.secondary-group .cm-content').first();await split.waitFor();
 assert.match(await split.innerText(),/右侧原文/);
 await split.click();await p.keyboard.press('Control+End');await p.keyboard.insertText('右侧追加');await p.keyboard.press('Control+s');
 // Wait for the save and document refresh before opening a context menu.
 await eventually(p,async()=> (await window.__TAURI_INTERNALS__.invoke('vault_command',{request:{op:'read',args:['副笔记.md']}})).text==='右侧原文右侧追加');
 // WebView2 retargets the blank page to the child HWND. Its original CDP
 // target is detached, so retain the real same-origin window returned by open.
 await p.evaluate(()=>{
   const original=window.open;
   window.open=(...args)=>{window.popped=original(...args);return window.popped};
 });
 await file('独立笔记').click({button:'right'});
 await p.getByRole('menuitem',{name:'移到新窗口'}).click();
 await p.waitForFunction(()=>window.popped?.document?.querySelector('.aux-group .cm-content')?.innerText.includes('独立原文'));
 const inserted=await p.evaluate(()=>{
    const doc=window.popped.document;
    const editor=doc.querySelector('.cm-content');
    editor.focus();const s=doc.getSelection();s.selectAllChildren(editor);s.collapseToEnd();
    return doc.execCommand('insertText',false,'独立追加');
 });
 assert.equal(inserted,true);
 await p.waitForFunction(()=>window.popped.document.querySelector('.cm-content').textContent.includes('独立追加'));
 await p.evaluate(()=>[...window.popped.document.querySelectorAll('button')].find(b=>b.innerText.trim()==='保存')?.click());
 await eventually(p,async()=> (await window.__TAURI_INTERNALS__.invoke('vault_command',{request:{op:'read',args:['独立笔记.md']}})).text.includes('独立追加'));
 assert.equal(await readFile(path.join(root,'副笔记.md'),'utf8'),'右侧原文右侧追加');
 await p.waitForFunction(()=>window.popped.document.querySelector('button[title="移回主窗口"]')?.disabled===false);
 await p.evaluate(()=>window.popped.document.querySelector('button[title="移回主窗口"]').click());
 await p.waitForFunction(()=>document.querySelector('.primary-group .cm-content')?.innerText.includes('独立追加'));
 await p.waitForFunction(()=>window.popped.closed);
 assert.equal((await invoke('vault:read','独立笔记.md')).text,'独立原文独立追加');
},async({root,profile})=>{
 await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
 for(const [file,text] of [['主笔记','主原文'],['副笔记','右侧原文'],['独立笔记','独立原文']])
   await writeFile(path.join(root,file+'.md'),text);
});
console.log('PASS: split + separate window, active editor save, merge, child destroyed');
