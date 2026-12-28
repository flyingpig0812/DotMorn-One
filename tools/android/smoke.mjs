// Exercise the real Android APK on an explicitly named disposable AVD.
// No emulator creation, real-device access, app reset or shared-folder cleanup.
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import assert from 'node:assert/strict';
import {mockStorage} from '../../apps/desktop/scripts/sync-fixture.ts';

const pkg='app.dotmorn.one.preview';
const serial=process.env.ANDROID_SERIAL??'';
const port=process.env.ANDROID_ADB_SERVER_PORT??'5037';
assert.match(serial,/^emulator-\d+$/,'Use an isolated dotmorn-ci emulator');
assert.match(port,/^\d+$/);
const adb=(...args)=>execFileSync('adb',['-P',port,'-s',serial,...args],{encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024}).trim();
const shell=(...args)=>adb('shell',...args);
const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
assert.equal(shell('getprop','ro.kernel.qemu'),'1');
assert.match(adb('emu','avd','name').split(/\r?\n/)[0],/^dotmorn-(ci|hw)(-\d+)?$/);
assert.match(shell('run-as',pkg,'pwd'),new RegExp('/'+pkg.replaceAll('.','\\.')+'$'));
const corpus=JSON.parse(readFileSync(new URL('../../tests/fixtures/portable.json',import.meta.url),'utf8'));
const src=mkdtempSync(join(tmpdir(),'dotmorn-android-'));
const name='DotMornQA-'+randomUUID().slice(0,8);
const ext='/sdcard/Documents/'+name;
for(const [note,data] of Object.entries(corpus)){
  const file=join(src,'send',note);
  mkdirSync(dirname(file),{recursive:true});
  writeFileSync(file,typeof data==='string'?data:Buffer.from(data.base64,'base64'));
}
shell('mkdir','-p','/sdcard/Documents');
shell('mkdir',ext);
adb('push',join(src,'send')+'/.',ext+'/');
const server=await mockStorage();
const local=adb('reverse','tcp:0','tcp:'+new URL(server.endpoint).port);
assert.match(local,/^\d+$/);
const endpoint='http://127.0.0.1:'+local+'/dav';

// AOSP DocumentsUI, en-US. Only interact with enabled controls owned by
// the system picker. The home screen, keyboard and app use different packages.
function systemNodes(){
  const file='/data/local/tmp/'+name+'-'+randomUUID().slice(0,6)+'.xml';
  try{shell('uiautomator','dump',file)}catch(e){
    // API 36 may stop the short-lived instrumentation process after flushing.
    if(e.status!==137||!String(e.stdout).includes('dumped to: '+file))throw e;
  }
  const xml=adb('exec-out','cat',file);
  const nodes=Array.from(xml.matchAll(/<node\s[^>]+>/g),m=>Object.fromEntries(
    Array.from(m[0].matchAll(/([\w-]+)="([^"]*)"/g),a=>[a[1],a[2]])));
  return nodes.filter(n=>n.package?.endsWith('.documentsui')&&n.enabled==='true');
}
async function select(label){
  for(let i=0;i<6;i++){
    const nodes=systemNodes();
    if(label==='Documents'&&nodes.some(n=>n.text===name))return;
    const node=nodes.find(n=>n.text?.toLowerCase()===label.toLowerCase());
    if(node){
      const [x,y,r,b]=node.bounds.match(/\d+/g).map(Number);
      shell('input','tap',String((x+r)>>1),String((y+b)>>1));
      console.log('DocumentsUI selected:',label);
      await pause(450);
      return;
    }
    if(label==='Documents'&&nodes.some(n=>n.text==='DotMornTest'||n.text?.startsWith('DotMornQA-'))){
      shell('input','keyevent','KEYCODE_BACK');
      await pause(500);
    }else await pause(300);
  }
  throw Error('DocumentsUI did not offer '+label);
}
async function launch(action){
  shell('am','force-stop',pkg);
  shell('am','start','-W','-n',pkg+'/.MainActivity');
  const pid=shell('pidof',pkg);
  assert.match(pid,/^\d+$/);
  const cdp=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid);
  assert.match(cdp,/^\d+$/);
  let ws;
  try{
    let target;
    for(let n=0;n<60&&!target;n++){
      await pause(300);
      try{
        const res=await fetch('http://127.0.0.1:'+cdp+'/json/list',{signal:AbortSignal.timeout(1200)});
        target=(await res.json()).find(p=>/^https?:\/\/tauri\.localhost\//.test(p.url));
      }catch{}
    }
    assert.ok(target,'DotMorn One debug WebView not found');
    const url=new URL(target.webSocketDebuggerUrl);
    url.host='127.0.0.1:'+cdp;
    ws=new WebSocket(url);
    await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail});
    let id=0;
    const pending=new Map();
    ws.onmessage=({data})=>{const r=JSON.parse(data);if(pending.has(r.id))pending.get(r.id)(r)};
    function send(method,params={}){
      const token=++id;
      return new Promise((ok,fail)=>{
        const expiry=setTimeout(()=>fail(Error('Timeout: '+method)),15000);
        pending.set(token,r=>{
          clearTimeout(expiry);pending.delete(token);
          if(r.error)fail(Error(r.error.message));else ok(r.result);
        });
        ws.send(JSON.stringify({method,id:token,params}));
      });
    }
    async function get(expression){
      const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
      return r.result.value;
    }

    async function check(expr,ms=15000){
      const end=Date.now()+ms;
      while(Date.now()<end){
        const v=await get(expr);
        if(v)return v;
        await pause(150);
      }
      throw Error('Condition timed out: '+expr.slice(0,120));
    }
    async function click(label){
      const ref='Array.from(document.querySelectorAll("button:not(:disabled)")).find(b=>b.innerText.trim()==='+JSON.stringify(label)+'||b.getAttribute("aria-label")==='+JSON.stringify(label)+')';
      await check('!!'+ref);
      await get(ref+'.click()');await pause(300);
    }
    async function fill(label,value){
      const selector=JSON.stringify('[aria-label="'+label+'"]');
      await check('!!document.querySelector('+selector+')');
      const input='document.querySelector('+selector+')';
      await get('(()=>{const x='+input+';Object.getOwnPropertyDescriptor(Object.getPrototypeOf(x),"value").set.call(x,'+JSON.stringify(value)+');x.dispatchEvent(new Event(x.tagName==="SELECT"?"change":"input",{bubbles:true}));return true})()');
      await pause(200);
    }
    await check('document.body?.innerText.includes("今日笔记")');
    await action({click,fill,check,send,get});
  }finally{
    ws?.close();
    adb('forward','--remove','tcp:'+cdp);
  }
}

try{
  await launch(async({click,check,fill,get,send})=>{
    await click('我的');
    await click('浅紫');
    await check('document.documentElement.dataset.theme==="lavender"');
    await click('查看第三方许可');
    await check('document.querySelector(".phone-notices")?.innerText.includes("Rust libraries / x86_64-linux-android")');
    await click('收起第三方许可');
    const grant=async()=>click((await get('document.body.innerText.includes("更换授权目录")'))?'更换授权目录':'选择并授权目录');
    await grant();
    await pause(1150);
    assert.ok(systemNodes().length);
    // Back can first walk up the tree remembered by DocumentsUI.
    for(let n=0;n<6;n++){
      if(n&&!shell('dumpsys activity activities | grep topResumedActivity | head -1').includes('.documentsui/'))break;
      shell('input','keyevent','KEYCODE_BACK');
      await pause(500);
    }
    await check('document.body.innerText.includes("已取消目录授权")');
    console.log('SAF cancellation returned to the app');
    await grant();
    await pause(1200);
    for(const step of ['Documents',name,'USE THIS FOLDER','ALLOW'])await select(step);
    await check('document.body.innerText.includes('+JSON.stringify(name)+')');
    await click('导入副本');
    await check('document.body.innerText.includes("已导入 6 个文件")');
    await click('我的');
    await click('导出新目录');
    const result=await check('document.querySelector(".phone-folder [role=status]")?.innerText.match(/已导出 6 个文件到 (DotMorn-[a-f0-9-]+)/)?.[1]');
    assert.match(result,/^DotMorn-[\da-f-]+$/);
    adb('pull',ext+'/'+result,join(src,'received'));
    for(const f of Object.keys(corpus))assert.deepEqual(readFileSync(join(src,'send',f)),readFileSync(join(src,'received',f)),f);
    console.log('SAF grant/cancellation and 6-file byte comparison OK');
    await click('笔记');
    await fill('搜索笔记','在手机上打开');
    await check('document.querySelectorAll(".phone-note").length===1 && document.querySelector(".phone-note").innerText.includes("2026-12-01")');
    await get('document.querySelector(".phone-note").click()');
    await click('预览笔记');
    await check('document.querySelector(".phone-reading img")?.naturalWidth===1');
    shell('input','keyevent','KEYCODE_BACK');
    await check('!!document.querySelector(".phone-doc:not([hidden]) .cm-content")');
    await get('document.querySelector(".cm-content").focus()');
    await pause(500);
    await send('Input.imeSetComposition',{text:'shouji',selectionStart:6,selectionEnd:6});
    await check('document.querySelector(".cm-content").innerText.includes("shouji")');
    await send('Input.insertText',{text:'手机复验 🍁'});
    await pause(1400);
    await check('document.querySelector(".phone-editor .phone-bar small").innerText==="已保存"');
    const paths=shell('run-as',pkg,'find','Libraries','-name','2026-12-01.md').split(/\r?\n/);
    assert.ok(paths.filter(p=>/^Libraries\/[0-9a-f-]{36}\/Daily\/2026-12-01\.md$/.test(p))
      .some(p=>adb('exec-out','run-as',pkg,'cat',p).includes('手机复验 🍁# 第一篇笔记 🍁\r\n')));
    console.log('Android WebView preview, image, back, IME persistence OK');
  });
  await launch(async({click,check,fill,get})=>{
    await check('document.body.innerText.includes("手机复验")');
    await click('任务');
    await fill('新任务','移动回归');
    await click('添加任务');
    const task='Array.from(document.querySelectorAll(".phone-note[role=checkbox]")).find(n=>n.innerText.includes("移动回归")&&!n.disabled)';
    await check('!!'+task);
    await get(task+'.click()');
    await check('!document.body.innerText.includes("移动回归")');
    await click('统计');
    await check('document.body.innerText.includes("移动回归")');
    await click('我的');
    await check('document.body.innerText.includes('+JSON.stringify(name)+')');
    await click('取消目录授权');
    await check('document.body.innerText.includes("选择并授权目录")');
    await fill('同步方式','webdav');
    await fill('WebDAV 地址',endpoint);
    await fill('用户名','loopback');
    await fill('WebDAV 密码',randomUUID());
    await click('保存设置');
    await check('document.querySelector("[aria-label=\\"WebDAV 密码\\"]")?.placeholder.includes("留空")');
    await click('预览同步');
    await click('执行本次同步');
    await check('!!document.querySelector(".phone-sync fieldset:enabled")');
    assert.ok(server.files.get('DotMorn-One/Daily/2026-12-01.md')?.toString().includes('手机复验'));
    assert.deepEqual(server.files.get('DotMorn-One/Assets/图.png'),Buffer.from(corpus['Assets/图.png'].base64,'base64'));
    console.log('Android task statistics, revoke, WebDAV preview and upload OK');
  });
  const peer=process.env.DOTMORN_ANDROID_PEER;
  if(peer){
    // Keep serving the loopback fixture while the second application is running.
    const {stdout}=await promisify(execFile)('xvfb-run',[
      '-a','-s','-screen 0 1512x982x24','dbus-run-session','--','python3','-u',
      'tools/linux/smoke.py',peer,new URL(server.endpoint).port
    ],{timeout:120000});
    console.log(stdout.trim());
    assert.equal(server.files.get('DotMorn-One/远端.md')?.toString(),'# 来自桌面\n');
  }else{
    server.put('远端.md','# 来自桌面\n');
  }
  await launch(async({click,check})=>{
    await click('我的');
    await check('document.body.innerText.includes("选择并授权目录")');
    await check('document.querySelector("[aria-label=\\"WebDAV 密码\\"]")?.placeholder.includes("留空")');
    await click('预览同步');
    await click('执行本次同步');
    await check('!!document.querySelector(".phone-sync fieldset:enabled")');
    await click('移除本机凭据');
    await check('!document.body.innerText.includes("移除本机凭据")');
    await click('笔记');
    await check('document.body.innerText.includes("来自桌面")');
    console.log('Android Keystore restart and download OK');
  });
}finally{
  server.close();
  adb('reverse','--remove','tcp:'+local);
  rmSync(src,{recursive:true,force:true});
}
