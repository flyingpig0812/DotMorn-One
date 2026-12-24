import {fixture,until} from './save-fixture.mjs';
import assert from 'node:assert/strict';
const f=await fixture();
try{
 let page=await f.launch();
 await f.settings();await f.button('关于与更新').click();
 const choice=f.button('更新方式');
 await choice.waitFor();assert.equal(await choice.innerText(),'自动更新');
 assert.equal(await choice.evaluate(el=>Math.round(el.getBoundingClientRect().width)),200);
 await choice.click();await page.getByRole('option',{name:'手动更新'}).click();
 await until(async()=>await choice.innerText()==='手动更新','手动模式');
 assert.equal(await f.button('检查频率').count(),0);
 await page.getByRole('switch',{name:'更新后重新启动'}).click();
 await until(async()=>!(await page.evaluate(async()=>(await window.desktop.updateCommand('status')).prefs.restart)),'保存设置');
 await f.stop();page=await f.launch();await f.settings();await f.button('关于与更新').click();
 assert.equal(await f.button('更新方式').innerText(),'手动更新');
 assert.equal(await page.getByRole('switch',{name:'更新后重新启动'}).getAttribute('aria-checked'),'false');
 await f.button('更新方式').click();await page.getByRole('option',{name:'自动更新'}).click();
 await f.button('检查频率').waitFor();
 await f.button('检查频率').click();await page.getByRole('option',{name:'每周'}).click();
 await until(async()=>await f.button('检查频率').innerText()==='每周','切换频率');
 console.log('Electron 更新设置、200px、切换方式、重启持久化通过');
}finally{await f.finish()}
