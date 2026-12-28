import {native} from './native-harness.mjs';
import {writeFile,readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
await native(async({p,invoke,root,profile,child,exe})=>{
  await p.locator('[data-item="托盘.md"]').waitFor();
  const opt=await invoke('tray:get');assert.equal(opt.enabled,false);
  const set={...opt,enabled:true,close:true,minimize:true,sync:false};
  await invoke('tray:set',set);
  assert.equal((await invoke('tray:get')).close,true);
  const visible=()=>invoke('tray:auto');
  async function waitVisible(on){
    for(let i=0;i<40;i++){if(await visible()===on)return;await sleep(100)}
    assert.fail('window visibility expected '+on);
  }
  await waitVisible(true);
  await invoke('tray:minimize');await waitVisible(false);
  const wake=async()=>{
    const second=spawn(exe,[],{windowsHide:true,env:{...process.env,DOTMORN_PROFILE:profile,
      WEBVIEW2_USER_DATA_FOLDER:path.join(path.dirname(profile),'second')}});
    const result=await once(second,'exit',{signal:AbortSignal.timeout(10000)});
    assert.equal(result[0],0);await waitVisible(true);
  };
  await wake();
  await p.getByTitle('关闭窗口',{exact:true}).first().click();await waitVisible(false);
  assert.equal(child.exitCode,null);
  await wake();
  await invoke('tray:set',{...set,enabled:false});
  assert.equal((await invoke('tray:get')).close,false);
  assert.equal(JSON.parse(await readFile(path.join(profile,'tray.json'),'utf8')).minimize,false);
  await invoke('layout:reset');
},async({root,profile})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'托盘.md'),'测试');
});
console.log('PASS: tray minimize, restore on second instance, close to tray, disable, exit');

// The isolated profiles do not register anything in Run. Exercise both login
// arguments and the no-tray fallback against the same executable as the UI.
for (const [arg,enabled] of [
  ['--dotmorn-one-login',true], ['--dottask-login',true], ['--dotmorn-one-login',false],
]) {
  await native(async({invoke,exe,profile})=>{
    assert.equal(await invoke('tray:auto'), !enabled);
    const marks = await invoke('work:startup-timing');
    assert.equal('showMs' in marks,!enabled);
    if (enabled) {
      const second=spawn(exe,[],{windowsHide:true,env:{...process.env,DOTMORN_PROFILE:profile,
        WEBVIEW2_USER_DATA_FOLDER:path.join(path.dirname(profile),'second')}});
      const [status]=await once(second,'exit',{signal:AbortSignal.timeout(10000)});
      assert.equal(status,0);
      for(let i=0;i<60&&!await invoke('tray:auto');i++)await sleep(100);
      assert.equal(await invoke('tray:auto'),true);
    }
  },async({profile})=>{
    await writeFile(path.join(profile,'tray.json'),JSON.stringify({enabled,quiet:true,close:false,sync:false}));
  },[arg]);
}
console.log('PASS: both quiet login switches, explicit wake and visible no-tray fallback');
