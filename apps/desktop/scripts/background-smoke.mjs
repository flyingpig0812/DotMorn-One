import { _electron as electron } from 'playwright';
import {createRequire} from 'node:module';
import {mkdtemp, mkdir, writeFile, rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir=await mkdtemp(path.join(tmpdir(),'DotMorn-One-job-test-'));
const a=path.join(dir,'A'),b=path.join(dir,'B'),profile=path.join(dir,'profile');
let app;
try{
  await mkdir(a);await mkdir(b);
  await writeFile(path.join(b,'B.md'),'第二个库');
  const deep=path.join(a,...Array(9).fill('层'));
  await mkdir(deep,{recursive:true});await writeFile(path.join(deep,'异常.md'),'x'.repeat(4194305));
  await writeFile(path.join(a,'A.md'),'旧版本');
  for(let i=0;i<20;i++){
    const folder=path.join(a,'目录'+i);
    await mkdir(folder);
    await Promise.all(Array.from({length:50},(_,n)=>writeFile(path.join(folder,n+'.md'),'数据库 SELECT * FROM C# .NET JavaScript 订单API user_id')));
  }
  const exe=process.argv[2];
  const launch=()=>electron.launch({executablePath:exe||createRequire(import.meta.url)('electron'),args:[...exe?[]:['.'],'--user-data-dir='+profile]});
  app=await launch();
  let page=await app.firstWindow();
  page.setDefaultTimeout(20000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.getByRole('button',{name:'选择文件夹',exact:true}).waitFor();
  const dialog=folder=>app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})},folder);
  await dialog(a);
  await page.getByRole('button',{name:'选择文件夹',exact:true}).click();
  const get=()=>page.evaluate(async()=> (await window.desktop.background('',Number.MAX_SAFE_INTEGER))?.job);
  const act=(id,x)=>page.evaluate(async([id,x])=>(await window.desktop.background(id,Number.MAX_SAFE_INTEGER,x))?.job,[id,x]);
  for(let i=0;i<100&&!(await get());i++)await page.waitForTimeout(20);
  const first=await get();
  await act(first.id,'暂停');
  await page.locator('.job-trigger').click();
  await page.getByRole('button',{name:'继续',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.job-pop').count(),0);
  const saved=await page.evaluate(async root=>{
    const d=window.desktop,n=await d.read('A.md');
    return (await d.save('A.md','更新版本',n.revision,root)).ok;
  },first.root);
  assert.ok(saved);
  await act(first.id,'继续');
  async function wait(){
    for(let i=0;i<300;i++){
      const state=(await get())?.state;
      if(['部分完成','已完成'].includes(state))return;
      if(state==='失败')throw Error(JSON.stringify(await get()));
      await page.waitForTimeout(60);
    }
    throw Error('等待后台任务超时');
  }
  await wait();
  assert.equal((await get()).state,"部分完成");
  const query=q=>page.evaluate(async q=>(await window.desktop.query(q,'','全部','',50)).total,q);
  assert.equal(await query('更新版本'),1);
  assert.equal(await query('旧版本'),0);
  assert.equal(await query(""),1001);
  for(const q of ['数据库','C#','.NET','订单API','user_id','select * from','javascript'])assert.equal(await query(q),1000,q);
  assert.ok((await get()).failures>=1);
  await writeFile(path.join(deep,'异常.md'),'已修复');
  await act(first.id,'重试');await wait();
  assert.equal(await query('已修复'),1);
  await act(first.id,'重建');
  assert.equal((await act(first.id,'取消')).state,'已取消');
  await act(first.id,'重试');
  for(let i=0;i<20;i++){
    await dialog(i%2?a:b);
    await page.evaluate(()=>window.desktop.choose());
  }
  await wait();
  assert.equal(await act(first.id,'取消'),undefined);
  assert.equal(await query('第二个库'),0);
  assert.equal(await query('更新版本'),1);
  assert.equal(await readFile(path.join(a,'A.md'),'utf8'),'更新版本');
  const active=await get();
  await act(active.id,'重建');
  await act(active.id,'暂停');
  // Only exit this isolated Electron test instance. Never terminate by process name.
  await app.evaluate(({app},expected)=>{
    if(app.getPath('userData')!==expected)throw Error('Unexpected profile');
    setTimeout(()=>app.exit(0),50);
  },profile);
  await app.waitForEvent('close',{timeout:10000});
  app=await launch();page=await app.firstWindow();
  await page.waitForFunction(()=>!!window.desktop);
  for(let i=0;i<200&&!(await get());i++)await page.waitForTimeout(30);
  if(!(await get())){await dialog(a);await page.evaluate(()=>window.desktop.choose())}
  await wait();
  assert.equal(await query('更新版本'),1);
  assert.equal(await query('已修复'),1);
  assert.equal(await query('第二个库'),0);
  assert.deepEqual(errors,[]);
  console.log('PASS pause/resume, Esc, simultaneous save, failed file retry, cancellation, 20 switches, literal queries, interrupted restart');
}finally{
  await app?.close();
  if(path.dirname(dir)===path.resolve(tmpdir())&&path.basename(dir).startsWith('DotMorn-One-job-test-'))await rm(dir,{recursive:true,force:true,maxRetries:3});
}
