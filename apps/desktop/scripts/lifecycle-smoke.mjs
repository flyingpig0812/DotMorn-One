import {eventually} from './eventually.mjs';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {copyFile,mkdtemp,mkdir,rm,readFile,writeFile,rename,stat,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import { _electron as electron } from 'playwright';
const dir=await mkdtemp(path.join(tmpdir(),'dt-lifecycle-')), profile=path.join(dir,'profile');
const a=path.join(dir,'测试库'),b=path.join(dir,'另一库'+'长目录名'.repeat(15));
const size=Number(process.argv.find(x=>x.startsWith('--size='))?.slice(7)??250);
const exe=process.argv.slice(2).find(x=>x.endsWith('.exe'));
let app;
try{
  await mkdir(a);await mkdir(b);
  await mkdir(path.join(a,'node_modules'));
  await mkdir(path.join(a,'build'));
  await writeFile(path.join(a,'node_modules','skip.md'),'排除依赖');
  await writeFile(path.join(a,'build','keep.md'),'构建文件');
  for(let i=0;i<size;i+=100)await Promise.all(Array.from({length:Math.min(100,size-i)},(_,k)=>
    writeFile(path.join(a,(i+k)+'.md'),'# 技术笔记 '+(i+k)+'\n数据库 SELECT * FROM C# .NET 订单API user_id\n'+('word '.repeat(390)))));
  const launch=()=>electron.launch({executablePath:exe||createRequire(import.meta.url)('electron'),args:[...exe?[]:['.'],'--user-data-dir='+profile]});
  app=await launch();
  let page=await app.firstWindow();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.getByRole('button',{name:'选择文件夹',exact:true}).waitFor();
  async function point(p){await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})},p)}
  const get=()=>page.evaluate(async()=>window.desktop.background('',Number.MAX_SAFE_INTEGER));
  const query=(q)=>page.evaluate(async q=>(await window.desktop.query(q,'','全部','',20)).total,q);
  async function wait(){
    const until=Date.now()+420000;
    while(Date.now()<until){
      const s=await get();
      if(s?.job?.state==='已完成')return s;
      if(s&&['部分完成','失败'].includes(s.job.state))throw Error(JSON.stringify(s.job));
      await page.waitForTimeout(80);
    }
    throw Error('等待超时');
  }
  await point(a);
  let start=Date.now();
  await page.getByRole('button',{name:'选择文件夹',exact:true}).click();
  const first=await wait();
  console.log('cold',size,Date.now()-start,first.job.storage,first.job.bytes,first.job.excluded);
  assert.equal(first.job.storage,'SQLite FTS5');
  assert.equal(await query('排除依赖'),0);
  assert.equal(await query('数据库'),size);
  assert.equal(await query('构建文件'),1);
  const menu=()=>page.locator('.workspace-name').click();
  await menu();await page.getByRole('button',{name:'关闭当前笔记库'}).or(page.getByRole('menuitem',{name:'关闭当前笔记库'})).first().click();
  await page.getByRole('button',{name:'选择文件夹',exact:true}).waitFor();
  assert.equal(await get(),null);
  if(process.argv.includes('--idle')){
    await app.evaluate(({dialog})=>{dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]})});
    const before=await stat(first.cache);
    assert.deepEqual(JSON.parse(await readFile(path.join(profile,'workspace.json'),'utf8')),{});
    console.log('observing closed vault',new Date().toISOString());
    await page.waitForTimeout(301000);
    assert.equal(await get(),null);
    assert.equal((await stat(first.cache)).mtimeMs,before.mtimeMs);
    console.log('PASS closed idle 301s');
    await point(a);
  }
  await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().includes('index.html'));if(win){win.restore();win.show();win.focus()}});
  await page.bringToFront();
  start=Date.now();
  await page.getByRole('button',{name:'选择文件夹',exact:true}).click();
  const again=await wait();
  console.log('warm',size,Date.now()-start,'reused',again.job.reused);
  assert.equal(again.job.reused,size+1);
  assert.equal(await query('user_id'),size);
  if(size>1000){
    console.log('PASS large, RSS MiB',await app.evaluate(()=>Math.round(process.memoryUsage().rss/1048576)));
  }else{
    const id=again.job.id;
    for(const [name,key] of [['浅色','light'],['深色','dark'],['浅紫','lavender']]){
      await page.locator('.theme-trigger').click();
      await page.getByRole('menuitemradio',{name,exact:true}).click();
      await page.waitForSelector('html[data-theme="'+key+'"]');
    }
    console.log('PASS themes');
    const action=x=>page.evaluate(async([id,x])=>window.desktop.background(id,Number.MAX_SAFE_INTEGER,x),[id,x]);
    const pref=patch=>page.evaluate(async([id,patch])=>window.desktop.indexPrefs(id,{...await window.desktop.indexPrefs(id),...patch}),[id,patch]);
    if(exe){
      const mcp=path.join(profile,'MCP'),server=path.join(mcp,'DotMornOne.Mcp.exe');
      await mkdir(mcp,{recursive:true});
      await copyFile(path.join(path.dirname(exe),'resources/app/dist/desktop/DotMornOne.Mcp.exe'),server);
      await writeFile(path.join(mcp,'policy.json'),JSON.stringify({root:again.job.root,enabled:true,allow:[],deny:[],rights:['notes']}));
      const client=new Client({name:'lifecycle-smoke',version:'1'});
      try{
        await client.connect(new StdioClientTransport({command:server,args:['--stdio'],stderr:'inherit'}));
        await action('重建');
        const [result,count]=await Promise.all([client.callTool({name:'notes_search',arguments:{query:'数据库'}}),query('数据库')]);
        assert.ok(!result.isError,result.content[0].text.slice(0,80));
        assert.equal(JSON.parse(result.content[0].text).total,size);
        assert.equal(count,size);
        await wait();
        console.log('PASS desktop + MCP concurrent search');
      }finally{await client.close()}
    }
    await action('重建');await action('取消');
    await writeFile(path.join(a,'transient.md'),'取消后测试');
    await page.waitForTimeout(1200);
    assert.equal((await get()).job.state,'已取消');
    await unlink(path.join(a,'transient.md'));
    await action('重试');await wait();
    await mkdir(path.join(a,'temporary'));
    await writeFile(path.join(a,'temporary','one.md'),'移走子目录');
    await action('检查');await wait();
    assert.equal(await query('移走子目录'),1);
    await action('重建');await action('暂停');
    await rename(path.join(a,'temporary'),path.join(dir,'moved'));
    await action('继续');
    await eventually(page,async()=>['已完成','部分完成'].includes((await window.desktop.background('',0))?.job.state));
    await action('检查');await wait();
    assert.equal(await query('移走子目录'),0);
    await pref({build:true,custom:['ABC/**/dist']});await wait();
    assert.equal(await query('构建文件'),0);
    await pref({persistent:false,build:false});assert.equal((await wait()).job.storage,'内存');
    await pref({persistent:true});await wait();
    await writeFile(path.join(a,'added.md'),'新笔记');
    await action('检查');await wait();assert.equal(await query('新笔记'),1);
    await rename(path.join(a,'added.md'),path.join(a,'moved.md'));
    await action('检查');await wait();assert.equal(await query('moved'),1);
    await unlink(path.join(a,'moved.md'));await action('检查');await wait();assert.equal(await query('新笔记'),0);
    await page.evaluate(id=>window.desktop.clearIndex(id),id);await wait();
    assert.equal(await stat(first.cache).then(()=>true,()=>false),false);
    assert.equal(await query('数据库'),size);
    await action('检查');await wait();
    assert.equal(await stat(first.cache).then(()=>true,()=>false),false);
    await action('重建');await wait();
    await action('重建');await action('暂停');
    await menu();await page.getByRole('menuitem',{name:'当前笔记库操作'}).click();
    await page.getByRole('menuitem',{name:'关闭并从列表移除'}).click();
    await page.getByRole('button',{name:'选择文件夹',exact:true}).waitFor();
    assert.equal(await get(),null);
    assert.equal((await page.evaluate(()=>window.desktop.recentVaults())).length,0);
    assert.ok((await readFile(path.join(a,'0.md'),'utf8')).includes('数据库'));
    await rename(a,a+'2');await rename(a+'2',a);
    await app.close();app=await launch();page=await app.firstWindow();
    await page.getByRole('button',{name:'选择文件夹',exact:true}).waitFor({timeout:15000});
    assert.equal(await get(),null);
    assert.equal((await page.evaluate(()=>window.desktop.orphanCaches())).length,1);
    await point(b);
    await page.getByRole('button',{name:'选择文件夹',exact:true}).click();
    const empty=await wait();assert.equal(empty.job.total,0);
    assert.equal(await query('数据库'),0);
    await page.setViewportSize({width:820,height:640});
    await page.getByRole('button',{name:'新建第一篇笔记'}).click({timeout:8000});
    await page.getByLabel('笔记名称').fill('关闭前保存');
    await page.getByRole('button',{name:'创建',exact:true}).click();
    await page.getByLabel('Markdown 编辑器').click();
    await page.keyboard.insertText('closing with unsaved text');
    await menu();
    const bounds=await page.locator('.library-current').boundingBox();
    assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=820);
    await page.getByRole('menuitem',{name:'关闭当前笔记库'}).click();
    await page.getByRole('button',{name:'选择文件夹',exact:true}).waitFor({timeout:8000});
    assert.ok((await readFile(path.join(b,'关闭前保存.md'),'utf8')).includes('closing with unsaved text'));
    console.log('PASS narrow menu and unsaved edits');
    await point(a);
    const chosen=await page.evaluate(()=>window.desktop.choose());
    await wait();
    await page.evaluate(p=>window.desktop.recentVaults(p),b);
    assert.equal((await get()).job.id,chosen.jobId);
    await page.evaluate(id=>window.desktop.background(id,0,'重建'),chosen.jobId);
    await page.evaluate(id=>window.desktop.background(id,0,'暂停'),chosen.jobId);
    await rename(a,a+'-gone');
    await page.evaluate(id=>window.desktop.background(id,0,'继续'),chosen.jobId);
    await eventually(page,async()=> (await window.desktop.background('',0))?.job.state==='失败',null,{timeout:12000});
    await page.evaluate(id=>window.desktop.closeLibrary(id,true),chosen.jobId);
    assert.equal(await get(),null);
    console.log('PASS empty, inactive removal, root unavailable');
    await rename(a+'-gone',a);
    for(const phase of ['扫描目录','建立索引','查询']){
      const next=await page.evaluate(()=>window.desktop.choose());
      if(phase==='查询')await wait();
      const tested=await page.evaluate(async({phase,id})=>{
        const d=window.desktop;
        if(phase==='建立索引'){
          const until=Date.now()+8000;
          while(Date.now()<until&&(await d.background(id,0)).job.phase!==phase)await new Promise(r=>setTimeout(r,4));
        }
        const state=(await d.background(id,0)).job;
        const pending=phase==='查询'?d.query('数据库','','全部','',1000).catch(()=>null):null;
        await d.closeLibrary(id,true);
        await pending;
        return state;
      },{phase,id:next.jobId});
      if(phase!=='查询'){assert.equal(tested.phase,phase);assert.equal(tested.state,'进行中')}
      assert.equal(await get(),null);
    }
    console.log('PASS remove during scan, indexing, query dispatch');
    assert.deepEqual(errors,[]);
    console.log('PASS lifecycle, exclusions, clear, restart');
  }
}finally{
  await app?.close();
  if(path.dirname(dir)===path.resolve(tmpdir())&&path.basename(dir).startsWith('dt-lifecycle-'))await rm(dir,{recursive:true,force:true,maxRetries:5});
}
