import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,realpath,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {_electron as electron} from 'playwright';
import {setTimeout as delay} from 'node:timers/promises';

const packaged=process.argv[2],shots=process.argv[3];
export async function until(test,what,seconds=9){
  const stop=Date.now()+seconds*1000;
  while(Date.now()<stop){if(await test())return;await delay(60)}
  throw Error('未达到预期：'+what);
}
export async function fixture(){
  const temp=await realpath(await mkdtemp(path.join(tmpdir(),'MyNode-autosave-')));
  const root=path.join(temp,'临时库'),profile=path.join(temp,'profile');
  const file=name=>path.join(root,name+'.md');
  const read=name=>readFile(file(name),'utf8');
  await mkdir(root);await mkdir(profile);
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  for(const name of ['查询优化','发布流程','读书笔记'])
    await writeFile(file(name),'# '+name+'\n\n原文检查\n');
  let app,page;
  const errors=[];
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const note=name=>button(name,page.getByRole('navigation',{name:'笔记',exact:true}));
  const shot=async name=>{if(shots)await page.screenshot({path:path.join(shots,name+'.png'),animations:'disabled',scale:'css'})};
  async function launch(empty=false,scale=0){
    app=await electron.launch({executablePath:packaged?path.resolve(packaged):createRequire(import.meta.url)('electron'),
      args:[...(packaged?[]:['.']),'--user-data-dir='+profile,...(scale?['--force-device-scale-factor='+scale]:[])],timeout:25000});
    page=await app.firstWindow();page.setDefaultTimeout(8500);
    page.on('pageerror',e=>errors.push(e.message));
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile);
    if(empty){await button('选择文件夹').waitFor();return page}
    await note('查询优化').waitFor();
    await until(()=>note('查询优化').isEnabled(),'工作区就绪');
    return page;
  }
  const drafts=()=>page.evaluate(root=>window.desktop.listDrafts(root),root);
  async function edit(text,scope=page,selector='.primary-group .cm-content'){
    const editor=scope.locator(selector);
    await editor.press('Control+End');await scope.keyboard.insertText(text);
    await until(async()=> (await editor.innerText()).includes(text),'正文输入 '+text);
  }
  async function menu(target,name){
    await target.click({button:'right'});
    await page.getByRole('menuitem',{name,exact:true}).click();
  }
  async function settings(){
    await page.keyboard.press('Control+,');
    const prefs=page.getByRole('dialog',{name:'设置',exact:true});
    await button('保存与恢复',prefs).click();return prefs;
  }
  async function stop(crash=false){
    if(!app)return;
    const instance=app;
    const done=instance.waitForEvent('close',{timeout:12000}).catch(()=>null);
    // 只终止此测试启动且配置目录精确匹配的实例，不枚举或结束其他进程。
    await instance.evaluate(({app},args)=>{
      if(app.getPath('userData')!==args.profile)throw Error('配置目录不符');
      if(args.crash)process.kill(process.pid,'SIGKILL');else app.exit(0);
    },{profile,crash}).catch(e=>{if(String(e).includes('配置目录不符'))throw e});
    await done;
    assert.ok(page.isClosed(),'测试程序没有退出');
    app=undefined;
  }
  async function finish(){
    try{await stop();assert.deepEqual(errors,[])}
    finally{await rm(temp,{recursive:true,force:true,maxRetries:6,retryDelay:160})}
  }
  return {root,profile,temp,file,read,button,note,launch,stop,finish,shot,edit,drafts,menu,settings,app:()=>app};
}
