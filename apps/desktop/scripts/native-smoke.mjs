import {nativeSequence} from './native-harness.mjs';
import {readFile} from 'node:fs/promises';
import {setTimeout as pause} from 'node:timers/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
if(process.env.DOTMORN_STARTUP_ONLY==='1'){
  await nativeSequence([async({p,invoke})=>{
    await p.getByRole('button',{name:'选择文件夹',exact:true}).waitFor();
    assert.equal((await invoke('about:details')).electron,'Tauri 2');
  }],async()=>{});
  console.log('PASS packaged Tauri startup');
}else await nativeSequence([async({p,invoke})=>{
 await p.getByRole('button',{name:'选择文件夹',exact:true}).waitFor();
 for(const [name,value] of [['浅色','light'],['浅紫','lavender'],['深色','dark']]){
    await p.locator('.theme-trigger').click();await p.getByRole('menuitemradio',{name,exact:true}).click();
    await p.waitForFunction(v=>document.documentElement.dataset.theme===v,value);
    for(let i=0;i<100&&await invoke('appearance:get')!==value;i++)await pause(30);
    assert.equal(await invoke('appearance:get'),value);
 }
 assert.equal((await invoke('about:details')).electron,'Tauri 2');
 await p.getByTitle('最大化窗口',{exact:true}).click();
 await p.getByTitle('还原窗口',{exact:true}).click();
 // A visual theme change is synchronous. The close path must persist the
 // last preference even if we do not wait for its IPC response here.
 for(const name of ['浅色','深色','浅紫']){
   await p.locator('.theme-trigger').click();
   await p.getByRole('menuitemradio',{name,exact:true}).click();
 }
},async({p,invoke,profile})=>{
 assert.equal(JSON.parse(await readFile(path.join(profile,'appearance.json'),'utf8')).theme,'lavender');
 assert.equal(await invoke('appearance:get'),'lavender');
 assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),'lavender');
}],async()=>{});
if(process.env.DOTMORN_STARTUP_ONLY!=='1')console.log('PASS: Tauri startup, persisted themes, maximization, close and relaunch');
