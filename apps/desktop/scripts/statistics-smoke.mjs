import { _electron as electron } from 'playwright';
import {createRequire} from 'node:module';
import {realpath,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir=await mkdtemp(path.join(os.tmpdir(),'dt-stats-'));
const a=path.join(await realpath(dir),'vault'),exe=process.argv[2];
const errors=[];
let app;
try{
  await mkdir(a);
  const today=new Date().toLocaleDateString('sv-SE');
  await writeFile(path.join(a,'a.md'),'- [ ] active #项目/开发 📅 '+today+'\n- [x] legacy\n- [x] migrated ✅ '+today);
  app=await electron.launch({executablePath:exe||createRequire(import.meta.url)('electron'),args:[...exe?[]:['.'],'--user-data-dir='+path.join(dir,'profile')]});
  const p=await app.firstWindow();
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(9000);
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})},a);
  await p.getByRole('button',{name:'选择文件夹',exact:true}).click();
  await p.waitForFunction(async()=> (await window.desktop.background('',0))?.job.state==='已完成');
  await p.waitForFunction(async root=>(await window.desktop.tasks(root)).length>=3,a);
  await p.waitForTimeout(1200);
  const toggle=async completed=>p.evaluate(async({root,completed})=>{
    const t=(await window.desktop.tasks(root)).find(x=>x.text==='active');
    if(!t)throw Error(JSON.stringify(await window.desktop.tasks(root)));
    return window.desktop.setTask({...t,root,completed});
  },{root:a,completed});
  assert.ok(await toggle(true));

  await p.getByRole('button',{name:/^任务清单/}).first().click();
  await p.locator('.task-tools [title="统计"]').click();
  const numbers=p.locator('.st-kpi strong');
  try{await numbers.first().waitFor()}catch(e){console.log(await p.locator('.st-page').innerText(),errors);throw e}
  assert.deepEqual(await numbers.allTextContents(),['1','1','2']);
  await p.locator('.st-heading .primary').click();await p.getByLabel('关闭',{exact:true}).last().click();
  await p.locator('.st-filters select').first().selectOption('开发');
  await p.waitForFunction(()=>document.querySelectorAll('.st-kpi strong')[2]?.textContent==='1');
  const surfaces=new Set();
  for(const [theme,w] of [['浅紫',1600],['深色',1366],['浅色',820],['跟随系统',1024]]){
    await p.setViewportSize({width:w,height:w===820?600:900});
    await p.locator('.theme-trigger').click();await p.getByRole('menuitemradio',{name:theme,exact:true}).click();
    await p.waitForTimeout(140);
    const m=await p.locator('.st-page').evaluate(el=>[el.clientWidth,el.scrollWidth,getComputedStyle(el.querySelector('.st-card')).backgroundColor]);
    if(process.env.DOTMORN_ONE_STATS_PREVIEW&&theme==='浅紫'){
      await p.locator('.st-page').screenshot({path:process.env.DOTMORN_ONE_STATS_PREVIEW});
    }
    console.log(theme,m);assert.ok(m[1]<=m[0]+1);surfaces.add(m[2]);
    assert.equal(await p.locator('.st-filters select').first().inputValue(),'开发');
  }
  assert.ok(surfaces.size>=2);
  await p.locator('.st-heat button').last().click();
  await p.locator('.st-entry').first().waitFor();
  await p.keyboard.press('Escape');
  await p.locator('.st-cover').waitFor({state:'hidden'});
  assert.ok(await toggle(false));
  await p.waitForFunction(()=>document.querySelectorAll('.st-kpi strong')[2]?.textContent==='0');
  assert.deepEqual(errors,[]);
  console.log('PASS stats, filters, themes, drawer, completion and undo');
}finally{
  await app?.close();
  await rm(dir,{recursive:true,force:true,maxRetries:5});
}
