// Exercise the handoff *after* the COM callback, with no registry writes,
// live toasts or production profile. The Rust test invokes the COM interface.
import {native} from './native-harness.mjs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as pause} from 'node:timers/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const cold=randomUUID(),warm=randomUUID(),other=randomUUID(),expired=randomUUID();
const arg=id=>'--dotmorn-reminder='+id;
const store=profile=>path.join(profile,'notification-actions.json');
const recordIds=async profile=>JSON.parse(await readFile(store(profile),'utf8')).map(v=>v.id);
await native(async({p,root,profile,exe,invoke})=>{
  const tasks=p.getByRole('region',{name:'任务清单'});
  const due=tasks.getByRole('checkbox',{name:/今日提醒/});
  const past=tasks.getByRole('checkbox',{name:/过期提醒/});
  await past.waitFor();
  assert.equal(await due.count(),0,'cold launch selected the wrong deadline filter');
  assert.deepEqual(await recordIds(profile),[warm,other]);
  const relay=async(id)=>{
    const child=spawn(exe,[arg(id)],{windowsHide:true,env:{...process.env,DOTMORN_PROFILE:profile,
      WEBVIEW2_USER_DATA_FOLDER:path.join(path.dirname(profile),'other')}});
    try {
      const [code]=await once(child,'exit',{signal:AbortSignal.timeout(15000)});
      assert.equal(code,0);
    } finally {
      if(child.exitCode===null) child.kill();
    }
  };
  await p.getByRole('toolbar',{name:'工作台工具'}).getByRole('button',{name:'笔记',exact:true}).click();
  await p.locator('[data-item="计划.md"]').first().dblclick();
  const editor=p.locator('.primary-group .cm-content').first();
  await editor.waitFor();
  await relay(expired);
  await relay(cold);
  await relay(other);
  for(let i=0;i<120&&(await recordIds(profile)).includes(other);i++)await pause(50);
  assert.deepEqual(await recordIds(profile),[warm]);
  assert.ok(await editor.isVisible(),'replayed or cross-vault click stole the editor');
  await editor.focus();
  await p.keyboard.press('Control+End');
  await p.keyboard.insertText('激活前输入');
  const tray=await invoke('tray:get');
  try {
    await invoke('tray:set',{...tray,enabled:true,minimize:true,sync:false});
    await invoke('tray:minimize');
    for(let i=0;i<80&&await invoke('tray:auto');i++)await pause(50);
    assert.equal(await invoke('tray:auto'),false);
    await relay(warm);
    await due.waitFor();
    assert.equal(await invoke('tray:auto'),true);
    assert.equal(await past.count(),0);
    assert.deepEqual(await recordIds(profile),[]);
    assert.match(await readFile(path.join(root,'计划.md'),'utf8'),/激活前输入/);
  } finally {
    await invoke('tray:set',tray);
  }
},async({profile,root})=>{
  const library=createHash('sha256').update(root.toLowerCase()).digest('hex');
  const at=Date.now();
  const today=new Date().toLocaleDateString('sv-SE');
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'计划.md'),'- [ ] 过期提醒 📅 2004-08-01\n- [ ] 今日提醒 📅 '+today+'\n');
  await writeFile(store(profile),JSON.stringify([
    {id:cold,library,at,filter:'已逾期'}, {id:warm,library,at,filter:'今天到期'},
    {id:other,library:'another',at,filter:'已逾期'},
    {id:expired,library,at:at-86400001,filter:'今天到期'},
  ]));
},[arg(cold)]);
console.log('PASS notification cold start, warm tray, deadline filters, draft preservation, expiry, duplicate and wrong vault');
