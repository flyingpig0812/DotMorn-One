// CDP is enabled only in the child we launch. Always use a disposable vault and browser profile.
import {chromium} from 'playwright';
import {mkdtemp,mkdir,realpath,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';

async function port(){
  const listener=createServer();
  await new Promise((ok,fail)=>listener.once('error',fail).listen(0,'127.0.0.1',ok));
  const number=listener.address().port;
  await new Promise(ok=>listener.close(ok));
  return number;
}
export async function native(test,prepare=async()=>{},args=[]){
 const temp=await realpath(await mkdtemp(path.join(os.tmpdir(),'dotmorn-test-')));
 try{await launch(test,prepare,temp,undefined,args)}
 finally{await rm(temp,{recursive:true,force:true,maxRetries:12,retryDelay:250})}
}
export async function nativeSequence(tests,prepare,executableForStep){
 const temp=await realpath(await mkdtemp(path.join(os.tmpdir(),'dotmorn-test-')));
 try{for(let i=0;i<tests.length;i++)await launch(tests[i],i===0?prepare:undefined,temp,executableForStep?.(i))}
 finally{await rm(temp,{recursive:true,force:true,maxRetries:12,retryDelay:250})}
}
async function launch(test,prepare,temp,entry=process.argv[2],args=[]){
 const profile=path.join(temp,'profile'),root=path.join(temp,'测试库 🚀');
 const exe=entry?path.resolve(entry):path.resolve(import.meta.dirname,'../../../target/debug/dotmorn-one.exe');
 const debug=await port(),url='http://127.0.0.1:'+debug;
 const errors=[];
 let browser,child,p;
 try{
  if(prepare){await mkdir(profile);await mkdir(root);
  await writeFile(path.join(profile,'tray.json'),JSON.stringify({enabled:false}));
  await prepare({profile,root,temp});}
  const started=performance.now();
  child=spawn(exe,args,{windowsHide:true,stdio:['ignore','inherit','inherit'],env:{...process.env,
    DOTMORN_PROFILE:profile,DOTMORN_TEST_PICKER:'1',WEBVIEW2_USER_DATA_FOLDER:path.join(temp,'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port='+debug}});
  child.on('error',e=>errors.push(e.message));
  // WebView2 can advertise a temporary about:blank target before the desktop
  // page exists. Attaching the debugger to it can stall the initial navigation.
  const isApp=url=>/^(?:https?:\/\/tauri\.localhost|http:\/\/127\.0\.0\.1:1420)(?:\/|$)/.test(url);
  let targets=[];
  const deadline=performance.now()+30000;
  while(performance.now()<deadline&&!browser){
    if(child.exitCode!==null||errors.length)throw Error('Tauri exited '+child.exitCode+' '+errors.join(','));
    try{
      const response=await fetch(url+'/json/list',{signal:AbortSignal.timeout(1500)});
      if(response.ok){
        targets=(await response.json()).filter(t=>t.type==='page').map(t=>t.url);
        if(targets.some(isApp))browser=await chromium.connectOverCDP(url,{timeout:3000});
      }
    }catch{}
    if(!browser)await pause(150);
  }
  assert.ok(browser,'WebView2 未加载应用页面，目标数 '+targets.length+'，空白页 '+targets.filter(t=>t==='about:blank').length);
  const ctx=browser.contexts()[0];
  for(let i=0;i<40&&!p;i++){
    p=ctx.pages().find(page=>!page.isClosed()&&isApp(page.url()));
    if(!p)await pause(100);
  }
  assert.ok(p,'未找到 DotMorn One 应用窗口');
  p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,220))});
  await p.locator('.theme-trigger').waitFor();
  console.log('Window ready',Math.round(performance.now()-started),'ms');
  const invoke=(name,...args)=>p.evaluate(([name,args])=>{
     const [domain,op]=name.split(':');
     return window.__TAURI_INTERNALS__.invoke(domain.replaceAll('-','_')+'_command',{request:{op,args}}).catch(e=>{throw new Error(name+' '+(e?.message??e))});
  },[name,args]);
  await test({p,invoke,profile,root,temp,child,exe});
  assert.deepEqual(errors,[]);
  if(!p.isClosed()){
    if(process.env.DOTMORN_TEST_MOBILE)await p.evaluate(()=>window.__TAURI_INTERNALS__.invoke('allow_close')).catch(()=>{});
    else await p.getByTitle('关闭窗口',{exact:true}).first().click().catch(()=>{});
    for(let i=0;i<36&&child.exitCode===null;i++)await pause(150);
  }
  assert.equal(child.exitCode,0,'窗口未正常退出');
 }catch(e){
   if(p&&!p.isClosed()){
     console.error(p.url(),(await p.locator('body').innerText({timeout:1200}).catch(()=>'' )).slice(0,370),errors);
     await p.screenshot({path:'../../.verify/native-error.png',timeout:1500}).catch(()=>{});
   }
   throw e;
 }finally{
  await browser?.close().catch(()=>{});
  if(child&&child.exitCode===null){child.kill();await pause(500)}
 }
}
