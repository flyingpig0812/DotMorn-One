import {native} from './native-harness.mjs';
import {execFileSync} from 'node:child_process';
import {writeFile,readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

await native(async({p,profile,root,invoke,child,exe})=>{
  await p.locator('[data-item="计划.md"]').waitFor();
  const shortcut=(enabled,accelerator)=>invoke('task-quick-add:set',{enabled,accelerator});
  assert.equal((await invoke('task-quick-add:get')).active,false);
  const invalid=await shortcut(true,'A');
  assert.ok(!invalid.active&&invalid.error);
  const key='CommandOrControl+Alt+Shift+F11';
  try{
    const active=await shortcut(true,key);
    assert.ok(active.active&&!active.error,active.error);
    assert.equal((await invoke('task-quick-add:get')).active,true);
    const tray=await invoke('tray:get');
    await invoke('tray:set',{...tray,enabled:true,minimize:true,sync:false});
    await invoke('tray:minimize');
    for(let i=0;i<40&&await invoke('tray:auto');i++)await sleep(100);
    assert.equal(await invoke('tray:auto'),false);
    execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File',
      path.join(import.meta.dirname,'windows-shortcut.ps1'),'-TestProcess',String(child.pid),
      '-TestBinary',exe],{windowsHide:true,timeout:15000});
    const title=p.locator('#task-dialog-title').filter({hasText:'新建任务'});
    await title.waitFor();
    assert.equal(await invoke('tray:auto'),true);
    await p.keyboard.press('Escape');
    await title.waitFor({state:'hidden'});
    await invoke('tray:set',tray);
  }finally{assert.equal((await shortcut(false,key)).active,false)}
  assert.equal(JSON.parse(await readFile(path.join(profile,'quick-add.json'),'utf8')).enabled,false);
  const reminder=(kind,arg)=>invoke('task-reminder:'+kind,root,arg);
  assert.equal((await reminder('get')).settings.enabled,false);
  await reminder('set',{enabled:true,time:'00:00'});
  let item;
  for(let i=0;i<40&&!item;i++){item=(await reminder('get')).summary;if(!item)await sleep(125)}
  assert.ok(item);assert.equal(item.overdue,1);
  assert.equal((await reminder('snooze',item.date)).summary,null);
  assert.equal((await reminder('set',{enabled:false,time:'08:22'})).summary,null);
  await assert.rejects(reminder('set',{enabled:true,time:'08:61'}));
  await assert.rejects(invoke('task-reminder:get',root+'-other'));
  assert.equal(await invoke('task-notification:status',root),'ready');
  assert.ok(!(await p.locator('body').innerText()).includes('平台暂不支持'));
},async({profile,root})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'计划.md'),'- [ ] 过去 📅 2004-08-01\n- [x] 完成 📅 2004-08-01\n');
});
console.log('PASS: shortcut registration, WM_HOTKEY wake from tray, quick task and unregister, reminder state, snooze, system permission query');
