import {eventually} from './eventually.mjs';
// A/B the two released-mode executables, including all browser subprocesses.
// Never scan operator vaults. The webview cache and profile are unique per pair.
import {chromium} from 'playwright';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,realpath,mkdir,writeFile,readFile,readdir,stat,rm} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
const [reference,tauri,rounds='5',count='1000']=process.argv.slice(2);
const n=Number(count),reuse=process.argv.includes('--reuse');
const paint=process.argv.includes('--paint'),idle=process.argv.includes('--idle');
assert.ok(!(paint&&idle),'Use separate runs for --paint and --idle');

// Compare two Tauri builds without passing Electron-only switches to the
// older EXE. Use an even round count for equal turns launching first.
const previous=process.argv.includes('--previous-tauri');
const referenceName=previous?'previous':'electron';
assert.ok(!previous || paint,'--previous-tauri requires --paint');
assert.ok(reference&&tauri&&Number.isInteger(n)&&n>0&&n<=100000);
assert.ok(Number.isInteger(Number(rounds))&&Number(rounds)>0&&Number(rounds)<=25);
// For controlled experiments only. Never pass these flags to the Electron
// reference. With no switch both apps keep their packaged renderer defaults.
const graphics=process.argv.filter(arg=>['--disable-gpu','--disable-gpu-compositing'].includes(arg));
assert.ok(graphics.length<=1,'Choose one WebView2 graphics mode');
if(graphics.length)console.log('EXPERIMENT WebView2 '+graphics[0]);
const samples=[];
const median=nums=>{
  if(!nums.length)return undefined;
  const sorted=[...nums].sort((a,b)=>a-b);
  const middle=Math.floor(nums.length/2);
  return nums.length%2 ? sorted[middle] : (sorted[middle-1]+sorted[middle])/2;
};
const inspect=fileURLToPath(new URL('../../../tools/windows/measure-tree.ps1',import.meta.url));
async function availablePort(){
  const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');
  const p=s.address().port;await new Promise(r=>s.close(r));return p;
}
// Collect the Performance entries after the first content is on screen. CDP
// connection timing and locator waits belong to the separate readiness run.
async function firstPaint(page,epoch,attachedAfter){
  const row=await page.evaluate(({epoch,attachedAfter})=>{
    const navigation=performance.getEntriesByType('navigation')[0];
    const paint=performance.getEntriesByName('first-contentful-paint')[0];
    if(!navigation||!paint)return null;
    const start=performance.timeOrigin-epoch;
    const elapsed=start+paint.startTime;
    const marks = Object.fromEntries(performance.getEntriesByType('mark')
      .filter(m=>['dotmorn:entry','dotmorn:workbench','dotmorn:shell','dotmorn:restored'].includes(m.name))
      .map(m=>[m.name.slice(8)+'Ms',Math.round(start+m.startTime)]));
    return {
      ...marks,
      navigationMs:Math.round(start),
      documentMs:Math.round(navigation.responseEnd),
      afterResponseMs:Math.round(paint.startTime-navigation.responseEnd),
      fcpFromSpawnMs:Math.round(elapsed),
      paintBeforeAttachment:elapsed<attachedAfter,
    };
  },{epoch,attachedAfter});
  assert.ok(row&&row.navigationMs>0&&row.fcpFromSpawnMs>0&&row.paintBeforeAttachment,
    'Expected a content paint before attaching to the foreground window ' +
    JSON.stringify({attachedAfter,navigationMs:row?.navigationMs,fcpMs:row?.fcpFromSpawnMs}));
  return row;
}
// The debug connection itself affects how WebView2 manages memory. Do not
// open a debugger port or poll page state in this mode.
async function sampleIdle({profile,root,native,round}){
  const env={...process.env,DOTMORN_PROFILE:profile,WEBVIEW2_USER_DATA_FOLDER:path.join(profile,'browser')};
  if(native&&graphics.length)env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=graphics[0];
  else delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
  delete env.ELECTRON_RUN_AS_NODE;
  const child=spawn(path.resolve(native?tauri:reference),native?[]:['--user-data-dir='+profile],{stdio:'ignore',env});
  await once(child,'spawn');
  try{
    const args=['-NoProfile','-NonInteractive','-File',inspect,'-AppId',String(child.pid),'-Idle'];
    if(!round)args.push('-WarmUp');
    const memory=JSON.parse(execFileSync('powershell.exe',args,{windowsHide:true,encoding:'utf8',timeout:90000}));
    // PowerShell requested a normal window close. Process exit events are
    // delivered to Node once execFileSync returns.
    for(let i=0;i<60&&child.exitCode===null;i++)await wait(100);
    assert.equal(child.exitCode,0,'Sampled process did not close normally');
    const recent=JSON.parse(await readFile(path.join(profile,'recent-vaults.json'),'utf8'));
    assert.ok(recent.includes(root),'Expected the isolated benchmark vault');
    const folder=path.join(profile,native?'index-rust':'indexes');
    const files=await readdir(folder,{recursive:true});
    const db=files.filter(name=>name.endsWith('.sqlite'));
    assert.equal(db.length,1,'Missing index');
    const indexBytes=(await stat(path.join(folder,db[0]))).size;
    assert.ok(indexBytes>0,'Empty index');
    assert.deepEqual(memory.map(m=>m.sec),round?[8,30,60]:[3]);
    const row={engine:native?'tauri':'electron',round,memory,indexBytes};
    for(const point of memory)row['privateMiB'+point.sec]=point.privateMiB;
    console.log(JSON.stringify(row));
    if(round)samples.push(row);
  }finally{
    if(child.exitCode===null){child.kill();await wait(500)}
  }
}
async function run(native,root,temp,round){
 const profile=path.join(temp,(native?'t':'e')+(reuse?0:round));
 await mkdir(profile,{recursive:true});
 for(const [name,value] of [['workspace',{root}],['tray',{enabled:false}],['appearance',{theme:'light'}]]){
   await writeFile(path.join(profile,name+'.json'),JSON.stringify(value));
 }
 if(idle)return sampleIdle({profile,root,native,round});
 const port=await availablePort(),cdp='http://127.0.0.1:'+port;
 const flags=['--remote-debugging-port='+port,'--remote-debugging-address=127.0.0.1'];
 if(native)flags.push(...graphics);
 if(paint)flags.push('--disable-backgrounding-occluded-windows','--disable-features=CalculateNativeWinOcclusion','--disable-renderer-backgrounding');
 const env={...process.env,DOTMORN_PROFILE:profile,WEBVIEW2_USER_DATA_FOLDER:path.join(profile,'browser'),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:flags.join(' ')};
 const started=performance.now(),epoch=Date.now();
 const child=spawn(path.resolve(native?tauri:reference),(native||previous)?[]:[...flags,'--user-data-dir='+profile],{windowsHide:!paint,stdio:'ignore',env});
 child.once('error',err=>console.error(err.message));
 let session;
 try{
   if(paint)await wait(2900);
   const attachedAfter=Date.now()-epoch;
   for(let i=0;i<500&&!session;i++){
     if(child.exitCode!==null)throw Error('Application exit '+child.exitCode);
     try{if((await fetch(cdp+'/json/version')).ok)session=await chromium.connectOverCDP(cdp,{timeout:2500})}catch{}
     if(!session)await wait(20);
   }
   assert.ok(session,'CDP unavailable');
   const ctx=session.contexts()[0];
   const page=ctx.pages()[0]||await ctx.waitForEvent('page',{timeout:10000});
   page.setDefaultTimeout(30000);
   await page.locator('.theme-trigger').waitFor();
   const ready=Math.round(performance.now()-started);
   await page.locator('[data-item="基准笔记.md"]').first().waitFor();
   const tree=Math.round(performance.now()-started);
   await eventually(page,async expected=>{
     try{
       const s=window.desktop?await window.desktop.indexState():await window.__TAURI_INTERNALS__.invoke('knowledge_command',{request:{op:'state',args:[]}});
       if(!s||s.indexing||s.activeTaskCount!==expected)return false;
       const args=['CommonMarker','','全部','',1];
       const reply=window.desktop?await window.desktop.query(...args):await window.__TAURI_INTERNALS__.invoke('work_command',{request:{op:'query',args}});
       return reply.total===expected-1;
     }catch{return false}
   },n+1,{timeout:120000,polling:40});
   const indexed=Math.round(performance.now()-started);
   const searches=await page.evaluate(async()=>{
     const times=[],counts=[];
     for(const q of ['unique000000','CommonMarker','000000','正文','unique-not-present','unique000000','CommonMarker']){
       const start=performance.now();
       const args=[q,'','全部','',40];
       const reply=window.desktop?await window.desktop.query(...args):await window.__TAURI_INTERNALS__.invoke('work_command',{request:{op:'query',args}});
       times.push(Math.round((performance.now()-start)*10)/10);counts.push(reply.total);
     }
     return {times,counts}
   });
   assert.deepEqual(searches.counts,[1,n,1,n,0,1,n]);
   const row={engine:native?'tauri':referenceName,round};
   if(paint){
     Object.assign(row,await firstPaint(page,epoch,attachedAfter));
     if(native && 'entryMs' in row){
       const before=Date.now()-epoch;
       row.native=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('work_command',
         {request:{op:'startup-timing',args:[]}}));
       const after=Date.now()-epoch;
       if(Number.isFinite(row.native.elapsedMs)){
         // The native clock starts at Rust entry. Bound its offset from
         // spawn using the actual IPC round trip, not a fixed correction.
         row.nativeOffsetMs=[before-row.native.elapsedMs,after-row.native.elapsedMs];
       }
       assert.ok(row.native.webViewMs>=row.native.beforeWebViewMs&&row.native.showMs>=row.native.webViewMs);
       assert.ok(row.shellMs>=row.entryMs && row.restoredMs>=row.shellMs,'Workbench did not restore');
     }
   }else{
     await wait(3000);
     const stats=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File',inspect,'-AppId',String(child.pid)],{windowsHide:true,encoding:'utf8',timeout:30000}));
     Object.assign(row,{ready,tree,indexed,query:median(searches.times),maxQuery:Math.max(...searches.times),...stats});
   }
   console.log(JSON.stringify(row));
   if(round>0)samples.push(row);
   await page.getByTitle('关闭窗口',{exact:true}).first().click().catch(()=>{});
   for(let i=0;i<60&&child.exitCode===null;i++)await wait(100);
   assert.equal(child.exitCode,0);
 }finally{
   await session?.close().catch(()=>{});
   if(child.exitCode===null){child.kill();await wait(500)}
 }
}
const temp=await realpath(await mkdtemp(path.join(os.tmpdir(),'dotmorn-compare-')));
try{
 const root=path.join(temp,'相同笔记库');await mkdir(root);
 await writeFile(path.join(root,'基准笔记.md'),'# 中文\n\n- [ ] 今天');
 for(let i=0;i<n;i+=100){
   const dir=path.join(root,'技术'+i);await mkdir(dir);
   await Promise.all(Array.from({length:Math.min(100,n-i)},(_,j)=>{
     const id=String(i+j).padStart(6,'0');
     return writeFile(path.join(dir,id+'.md'),'# 笔记 '+id+'\n\n正文 CommonMarker unique'+id+' #学习\n- [ ] 任务 '+id+'\n'+'a'.repeat(1960))
   }));
 }
 for(let i=(reuse||paint)?-1:0;i<Number(rounds);i++)for(const native of i%2?[true,false]:[false,true]){
   await run(native,root,temp,i+1);
 }
 const results={};
 const metrics=idle ? [8,30,60].map(sec=>'privateMiB'+sec) : paint
   ?['navigationMs','documentMs','afterResponseMs','fcpFromSpawnMs']
   :['ready','tree','indexed','query','maxQuery','privateMiB','workingSetMiB','cpuSingle','cpuTotal'];
 for(const key of metrics){
   const take=name=>median(samples.filter(s=>s.engine===name&&(!key.startsWith('cpu')||s.cpuStable)).map(s=>s[key]));
   const old=take(referenceName),current=take('tauri');
   results[key]={old,current,gain:old?Math.round((1-current/old)*1000)/10:null};
 }
 console.log('MEDIAN '+JSON.stringify(results));
}finally{
 await rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:300});
}
