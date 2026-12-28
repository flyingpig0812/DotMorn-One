// Runs only on an otherwise disposable GitHub-hosted Windows VM after clean setup.
import { createRequire } from 'node:module';
const { chromium } = createRequire(resolve('apps/desktop/package.json'))('playwright');
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, realpathSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { createHash, randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
const env=process.env;
assert.ok(env.GITHUB_ACTIONS==='true' && env.DOTMORN_JOB_HOST==='github-hosted' && env.RUNNER_OS==='Windows' &&
  env.RUNNER_TEMP && process.platform==='win32' && !env.DOTMORN_PROFILE && env.PREVIEW_ARTIFACTS);
const profile=join(env.APPDATA,'app.dotmorn.one');
const exe=join(env.LOCALAPPDATA,'DotMorn One','dotmorn-one.exe');
const uninstaller=join(env.LOCALAPPDATA,'DotMorn One','uninstall.exe');
const installer=resolve(process.argv[2]);
const {version}=JSON.parse(readFileSync('apps/desktop/package.json','utf8'));
assert.equal(installer,resolve(env.PREVIEW_ARTIFACTS,'DotMorn-One-'+version+'-win-x64-Setup.exe'));
assert.ok(!existsSync(exe) && !existsSync(uninstaller));
const storage=realpathSync.native(env.RUNNER_TEMP)+'\\test-installed-library';
const entry=()=>spawnSync('reg.exe',['query','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run','/v','DotMorn One'],{encoding:'utf8',windowsHide:true});
const loginFlag='--dotmorn-one-login';
const matches=()=>{const r=entry();return r.status===0 && r.stdout.trim().toLowerCase().endsWith(('"'+exe+'" '+loginFlag).toLowerCase())};
{
 assert.notEqual(entry().status,0);
 assert.ok(!existsSync(join(profile,'workspace.json')));
 mkdirSync(profile,{recursive:true});
 mkdirSync(storage);
 writeFileSync(join(profile,'workspace.json'),JSON.stringify({root:realpathSync.native(storage)}),{flag:'wx'});
 writeFileSync(join(storage,'case.md'),'# Acceptance\n- [ ] Reminder 📅 2004-08-01\n',{flag:'wx'});
}
const wait=async(fn,max=250)=>{for(let i=0;i<max;i++){let result=await fn();if(result)return result;await delay(100)}throw Error("Native application check timed out")};
async function check(args){
 const server=createServer();
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 await new Promise(res=>server.close(res));
 const address='http://127.0.0.1:'+port;
 const testEnv={...env,WEBVIEW2_USER_DATA_FOLDER:join(env.RUNNER_TEMP,'installed-test-browser'),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port='+port};
 const proc=spawn(exe,args,{env:testEnv,windowsHide:true,stdio:'ignore'});
 let browser;
 try{
  await wait(async()=>{assert.equal(proc.exitCode,null);try{return(await fetch(address+'/json/version')).ok}catch{return false}});
  browser=await chromium.connectOverCDP(address,{timeout:10000});
  const page=await wait(async()=>browser.contexts()[0]?.pages()[0]);
  await wait(async()=>page.evaluate(()=>!!window.__TAURI_INTERNALS__?.invoke && !!document.querySelector('.theme-trigger')).catch(()=>false));
  const call=(domain,op,...args)=>page.evaluate(async ([domain,op,args])=>{
    try {return await window.__TAURI_INTERNALS__.invoke(domain+'_command',{request:{op,args}})}
    catch(error){throw new Error(domain+'.'+op+' '+(error.code||'')+' '+(error.message||String(error)))}
  },[domain,op,args]);
  const state=await call('tray','get');
  const status=await call('updates','command','status');
  console.log('Installed build update channel',status.kind,'canUpdate',status.canUpdate);
  assert.equal(status.kind,'setup');
  assert.equal(status.canUpdate,process.env.GITHUB_REF_TYPE==='tag','Update trust configuration mismatch');
  if(!args.length){
   assert.equal(state.startup,false);
   await page.locator('[data-item="case.md"]').first().waitFor({state:'attached',timeout:25000});
   assert.ok(await call('tray','auto'));
   await call('tray','set',{...state,enabled:true,quiet:true,minimize:true,startup:true,sync:false,close:false,confirm:false});
   assert.ok((await call('tray','get')).startup && matches());
   console.log('PASS installed application creates the exact per-user login command');
   assert.equal(await call('tray','auto'),true,'The normal launch should show the UI when sync is off');
   const vault=realpathSync.native(storage);
   const notification=await call('task_notification','status',vault);
   assert.ok(['ready','unsupported'].includes(notification));
   console.log('Installed notification API status',notification);
   const actions=join(profile,'notification-actions.json');
   let id;
   if(notification==='ready'){
    await call('task_notification','test',vault);
    id=JSON.parse(readFileSync(actions,'utf8')).at(-1).id;
    console.log('PASS Windows accepted a test toast');
   } else {
    // Still exercise the registered COM server on runners without an
    // interactive notification surface. Only seed a brand new VM profile.
    console.log('SKIP actual notification submission, testing COM with an isolated fixture');
    id=randomUUID();
    const library=createHash('sha256').update(realpathSync.native(storage).toLowerCase()).digest('hex');
    writeFileSync(actions,JSON.stringify([{id,library,at:Date.now(),filter:'已逾期'}]),{flag:'wx'});
   }
   await call('tray','minimize');
   await wait(async()=>!(await call('tray','auto')));
   const activated=spawnSync('pwsh.exe',['-NoProfile','-NonInteractive','-File',
     resolve('tools/windows/check-toast.ps1'),id],{windowsHide:true,stdio:'inherit',timeout:45000});
   assert.equal(activated.status,0,'Installed notification server did not handle COM activation');
   await page.getByRole('region',{name:'任务清单'}).waitFor({timeout:25000});
   assert.ok(await call('tray','auto'),'COM did not restore the installed window');
   assert.ok(!JSON.parse(readFileSync(actions,'utf8')).some(entry=>entry.id===id));
   console.log('PASS registered COM activation restored the installed task list and consumed its action');
  }else{
   assert.ok(state.startup && state.enabled && state.quiet && !state.sync);
   assert.equal(await call('tray','auto'),false,'Expected hidden start');
   console.log('PASS installed login argument starts to tray',args[0]);
   const second=spawn(exe,[],{env:testEnv,windowsHide:true,stdio:'ignore'});
   try{await wait(async()=>await call('tray','auto'));await wait(()=>second.exitCode!==null);assert.equal(second.exitCode,0)}
   finally{if(second.exitCode===null)second.kill()}
   console.log('PASS second normal launch restores the installed app');
  }
  await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('allow_close')).catch(()=>{});
  await wait(()=>proc.exitCode!==null);
  assert.equal(proc.exitCode,0);
 } finally {await browser?.close().catch(()=>{});if(proc.exitCode===null)proc.kill()}
}
function installerStep(file,args) {
 const run=spawnSync(file,args,{stdio:'ignore',windowsHide:true,timeout:150000});
 assert.equal(run.status,0,'Unexpected installer result for '+args.join(' '));
}
try {
 installerStep(installer,['/S','/NS']);
 assert.ok(existsSync(exe) && existsSync(uninstaller));
 await check([]);
 await delay(1600);
 installerStep(installer,['/S','/NS','/UPDATE']);
 assert.ok(matches(),'Installer must retain the registered login command on repair');
 console.log('PASS same version repair preserves the installed login entry');
 await check([loginFlag]);
 await delay(1800);
 await check(['--dottask-login']);
} finally {
 if(existsSync(uninstaller)){installerStep(uninstaller,['/S']);await wait(()=>!existsSync(exe) && !existsSync(uninstaller))}
}
assert.notEqual(entry().status,0);
console.log('PASS uninstaller withdrew the application-owned login entry');
