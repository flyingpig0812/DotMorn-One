import {native} from './native-harness.mjs';
import {writeFile,readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const args=[];
await native(async({p,invoke,root,profile,child,exe})=>{
  await p.locator('[data-item="关联文档.md"]').waitFor();
  const openByShell=async(...names)=>{
    const second=spawn(exe,names.map(s=>path.join(root,s)),{windowsHide:true,env:{...process.env,DOTMORN_PROFILE:profile,
      WEBVIEW2_USER_DATA_FOLDER:path.join(path.dirname(profile),'other')}});
    const [status]=await once(second,'exit',{signal:AbortSignal.timeout(10000)});
    assert.equal(status,0);
  };
  await p.waitForFunction(()=>document.querySelector('.primary-group .cm-content')?.textContent?.includes('激活的目标'));
  await openByShell('忽略.txt','关联文档.md');
  const editor=p.locator('.primary-group .cm-content').first();
  await editor.waitFor();
  assert.match(await editor.innerText(),/激活的目标 🚀/);
  await editor.click();await p.keyboard.press('Control+End');
  await p.keyboard.insertText('文件切换前的草稿');
  await openByShell('第二篇.md');
  await p.waitForFunction(()=>document.querySelector('.primary-group .cm-content')?.textContent?.includes('第二个目标'));
  assert.match(await readFile(path.join(root,'关联文档.md'),'utf8'),/文件切换前的草稿/);
  assert.equal(await invoke('work:has-associated'),false);
  assert.equal(await invoke('work:open-associated',path.join(root,'忽略.txt')),null);
  await openByShell('已移走.md','白板 1.canvas','白板 1.canvas');
  await p.locator('.diagram[aria-label="白板"]').waitFor();
  await openByShell('资料 2.base');
  await p.locator('tbody').filter({hasText:'关联文档'}).first().waitFor();
  await openByShell('大写 路径.MD');
  await p.waitForFunction(()=>document.querySelector('.primary-group .cm-content')?.textContent?.includes('大小写测试'));
  await openByShell('大写 路径.MD');
  await p.waitForFunction(()=>document.querySelector('.primary-group .cm-content')?.textContent?.includes('大小写测试'));
  const status=await invoke('work:associations','status');
  assert.deepEqual(status.entries.map(e=>e.ext),['md','canvas','base']);
  assert.equal(status.canRegister,false,'isolation must not register system defaults');
  await assert.rejects(invoke('work:associations','default','exe'));
  await p.getByRole('button',{name:'设置',exact:true}).first().click();
  await p.getByRole('button',{name:'文件关联',exact:true}).click();
  const section=p.getByRole('region',{name:'文件关联'});
  await section.locator('.file-associations li').last().waitFor();
  assert.equal(await section.locator('li').count(),3);
  for(const ext of ['.md','.canvas','.base'])assert.ok((await section.innerText()).includes(ext));
  await section.getByRole('button',{name:'重新检测'}).click();
  await section.locator('[aria-busy="false"]').waitFor();
  assert.equal(await section.locator('[role="alert"]').count(),0);
  const cdp=await p.context().newCDPSession(p);
  for(const width of [1360,820]){
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:width===820?600:860,deviceScaleFactor:1,mobile:false});
    await sleep(200);
    assert.ok(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.ok(await section.locator('img').evaluateAll(imgs=>imgs.length===3&&imgs.every(i=>i.naturalWidth>0)));
    if(process.env.DOTMORN_ASSOC_SCREENSHOT)await p.screenshot({path:path.resolve(process.env.DOTMORN_ASSOC_SCREENSHOT,'assoc-'+width+'.png')});
  }
  await p.getByRole('button',{name:'关闭设置',exact:true}).click();
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  for(const theme of ['浅色','深色','浅紫','跟随系统']){
    await p.locator('.theme-trigger').click();
    await p.getByRole('menuitemradio',{name:theme,exact:true}).click();
    await p.getByRole('button',{name:'设置',exact:true}).first().click();
    await p.getByRole('button',{name:'文件关联',exact:true}).click();
    await section.locator('.file-associations li').last().waitFor();
    assert.equal(await section.locator('li').count(),3);
    assert.ok(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await p.getByRole('button',{name:'关闭设置',exact:true}).click();
  }
  await p.getByTitle('关闭窗口',{exact:true}).first().click();
  for(let i=0;child.exitCode===null&&i<50;i++)await sleep(120);
  const state=JSON.parse(await readFile(path.join(profile,'window-state.json'),'utf8'));
  assert.ok(state.main.width>500);
},async({root,profile})=>{
  args.push(path.join(root,'关联文档.md'));
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'白板 1.canvas'),'{"nodes":[],"edges":[]}');
  await writeFile(path.join(root,'资料 2.base'),'filters: \'file.ext == "md"\'\nviews:\n  - type: table\n    name: 示例\n');
  await writeFile(path.join(root,'大写 路径.MD'),'# 大小写测试');
  await writeFile(path.join(root,'忽略.txt'),'不可关联');
  await writeFile(path.join(root,'关联文档.md'),'激活的目标 🚀');
  await writeFile(path.join(root,'第二篇.md'),'第二个目标');
},args);
console.log('PASS: cold start, themes, file activation, dirty save, queue boundaries, persisted window geometry');
