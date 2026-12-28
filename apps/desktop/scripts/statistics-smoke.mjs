import {fixture,checkStatistics} from './statistics-parity.mjs';
import {eventually} from './eventually.mjs';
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
  await writeFile(path.join(a,'a.md'),fixture());
  app=await electron.launch({executablePath:exe||createRequire(import.meta.url)('electron'),args:[...exe?[]:['.'],'--user-data-dir='+path.join(dir,'profile')]});
  const p=await app.firstWindow();
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(9000);
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})},a);
  await p.getByRole('button',{name:'选择文件夹',exact:true}).click();
  await eventually(p,async()=> (await window.desktop.background('',0))?.job.state==='已完成');
  await eventually(p,async root=>(await window.desktop.tasks(root)).length>=3,a);
  await p.waitForTimeout(1200);
  const toggle=async completed=>p.evaluate(async({root,completed})=>{
    const t=(await window.desktop.tasks(root)).find(x=>x.text==='active');
    if(!t)throw Error(JSON.stringify(await window.desktop.tasks(root)));
    return window.desktop.setTask({...t,root,completed});
  },{root:a,completed});
  await checkStatistics(p,toggle);
  assert.deepEqual(errors,[]);
  console.log('PASS stats, filters, themes, drawer, completion and undo');
}finally{
  await app?.close();
  await rm(dir,{recursive:true,force:true,maxRetries:5});
}
