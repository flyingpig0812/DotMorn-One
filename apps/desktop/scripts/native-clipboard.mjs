import {eventually} from './eventually.mjs';
import {native} from './native-harness.mjs';
import {writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
await native(async({p,root})=>{
  await p.getByText('剪贴板测试',{exact:true}).first().click();
  const editor=p.locator('.primary-group .cm-content').first();
  await editor.waitFor();
  // Never touch the operator's clipboard.
  await p.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{read:async()=>[new ClipboardItem({'text/plain':new Blob(['来自测试剪贴板 🚀'],{type:'text/plain'})})]}});
    document.execCommand=(action)=>{
      if(!['copy','cut'].includes(action))return false;
      const data=new DataTransfer();
      const event=new ClipboardEvent(action,{clipboardData:data,bubbles:true,cancelable:true});
      document.activeElement.dispatchEvent(event);
      window.copied=data.getData('text/plain');return event.defaultPrevented;
    };
  });
  await editor.click();await p.keyboard.press('Control+End');
  await p.keyboard.press('Control+Shift+v');
  await p.waitForFunction(()=>document.querySelector('.cm-content')?.textContent?.includes('来自测试剪贴板'));
  await editor.click({button:'right'});
  await p.getByRole('button',{name:'复制',exact:true}).first().click();
  assert.match(await p.evaluate(()=>window.copied),/来自测试剪贴板/);
  await editor.click({button:'right'});await p.getByRole('button',{name:'剪切',exact:true}).first().click();
  assert.match(await p.evaluate(()=>window.copied),/来自测试剪贴板/);
  assert.doesNotMatch(await editor.innerText(),/来自测试剪贴板/);
  await p.keyboard.press('Control+z');
  await p.keyboard.press('Control+s');
  await p.waitForFunction(()=>document.querySelector('.cm-content')?.textContent?.includes('来自测试剪贴板'));
  await eventually(p,async()=> (await window.__TAURI_INTERNALS__.invoke('vault_command',{request:{op:'read',args:['剪贴板测试.md']}})).text.includes('来自测试剪贴板'));
  assert.match(await readFile(path.join(root,'剪贴板测试.md'),'utf8'),/来自测试剪贴板/);
},async({root,profile})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'剪贴板测试.md'),'正文');
});
console.log('PASS: WebView2 editor plain paste, copy/cut menu, undo and save using isolated clipboard');
