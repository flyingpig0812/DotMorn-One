import {native} from './native-harness.mjs';
import {writeFile,readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
await native(async({p,invoke,root,profile,child,exe})=>{
  await p.locator('[data-item="关联文档.md"]').waitFor();
  const openByShell=async(...names)=>{
    const second=spawn(exe,names.map(s=>path.join(root,s)),{windowsHide:true,env:{...process.env,DOTMORN_PROFILE:profile,
      WEBVIEW2_USER_DATA_FOLDER:path.join(path.dirname(profile),'other')}});
    const [status]=await once(second,'exit',{signal:AbortSignal.timeout(10000)});
    assert.equal(status,0);
  };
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
  await p.getByTitle('关闭窗口',{exact:true}).first().click();
  for(let i=0;child.exitCode===null&&i<50;i++)await sleep(120);
  const state=JSON.parse(await readFile(path.join(profile,'window-state.json'),'utf8'));
  assert.ok(state.main.width>500);
},async({root,profile})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'忽略.txt'),'不可关联');
  await writeFile(path.join(root,'关联文档.md'),'激活的目标 🚀');
  await writeFile(path.join(root,'第二篇.md'),'第二个目标');
});
console.log('PASS: file activation, dirty save, queue boundaries, persisted window geometry');
