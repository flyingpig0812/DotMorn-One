import {nativeSequence} from './native-harness.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';

// Only inspect WebView2 children of this disposable application. Never print
// command lines, as they may contain system-specific or private arguments.
function lowMemoryActive(child){
  const pid=child.pid;
  assert.ok(Number.isInteger(pid)&&pid>0&&child.exitCode===null);
  const result=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    '$browser=Get-CimInstance Win32_Process -Filter "ParentProcessId='+pid+' AND Name=\'msedgewebview2.exe\'"; '+
    'if(!$browser){throw "WebView2 missing"}; [bool]($browser.CommandLine -match "--disable-gpu-compositing")'
  ],{windowsHide:true,encoding:'utf8'}).trim();
  assert.match(result,/^(True|False)$/);
  return result==='True';
}

const file='长文与渲染.md';
const body=Array.from({length:4000},(_,i)=>'第 '+(i+1)+' 行 · 笔记与任务 🍃').join('\n');
const verify=expected=>async({p,invoke,child,root,profile})=>{
  assert.equal((await invoke('tray:get')).lowMemory,expected);
  assert.equal(lowMemoryActive(child),expected);
  await p.locator('[data-item="'+file+'"]').click();
  const editor=p.locator('.primary-group .cm-content').first();
  await editor.waitFor();
  await editor.click();
  await p.keyboard.press('Control+End');
  await p.waitForFunction(()=>document.querySelector('.cm-content').textContent.includes('第 4000 行'));
  await p.keyboard.press('Control+Home');
  await p.waitForFunction(()=>document.querySelector('.cm-content').textContent.includes('第 1 行'));
  assert.equal(await readFile(path.join(root,file),'utf8'),body);
  await p.locator('.tool-rail [aria-label="设置"]').click();
  await p.getByRole('button',{name:'启动与退出',exact:true}).click();
  const option=p.getByRole('checkbox',{name:'低内存模式',exact:true});
  await option.waitFor();
  assert.equal(await option.isChecked(),expected);
  assert.ok(await option.isEnabled());
  await option.click();
  await p.getByRole('button',{name:'保存设置',exact:true}).click();
  await option.waitFor({state:'hidden'});
  assert.equal(JSON.parse(await readFile(path.join(profile,'tray.json'),'utf8')).lowMemory,!expected);
  assert.equal(lowMemoryActive(child),expected);
};
await nativeSequence([verify(true),verify(false),async({child,invoke})=>{
  assert.equal((await invoke('tray:get')).lowMemory,true);
  assert.equal(lowMemoryActive(child),true);
}],async({root,profile})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,file),body);
});
console.log('PASS: WebView2 compositor preference, long note navigation and two restarts');
