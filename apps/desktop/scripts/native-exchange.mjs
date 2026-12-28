// Two Windows launches either side of tools/linux/exchange.py. No remote or personal library.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,readdir,realpath,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {native} from './native-harness.mjs';

const [, , executable,action,folder]=process.argv;
assert.ok(process.platform==='win32'&&executable&&['create','verify'].includes(action)&&folder);
const base=await realpath(folder),root=path.join(base,'双端 交换 🍁');
const fixture=JSON.parse(await readFile(new URL('../../../tests/fixtures/portable.json',import.meta.url),'utf8'));
const records=Object.entries(fixture).map(([name,value])=>[name,typeof value==='string'?Buffer.from(value):Buffer.from(value.base64,'base64')]);
const marker=path.join(base,'dotmorn-exchange-v1');
const git=(...args)=>execFileSync('git',['-C',root,'-c','core.autocrlf=false','-c','core.fsmonitor=false',...args],{
  windowsHide:true,stdio:'pipe',encoding:'utf8',env:{...process.env,GIT_CONFIG_GLOBAL:'NUL',GIT_CONFIG_NOSYSTEM:'1'}
});
const windows='# Windows\r\n- [ ] 桌面首端写入 🚀\r\n';
const linux='# Linux\n- [x] 另一端回复 ✅ 2026-12-01\n';
const sent='包含 空格.md';
if(action==='create'){
  assert.deepEqual(await readdir(base),[],'create must begin with an empty, dedicated directory');
  await mkdir(root);
  for(const [file,bytes] of records){
    await mkdir(path.dirname(path.join(root,file)),{recursive:true});
    await writeFile(path.join(root,file),bytes,{flag:'wx'});
  }
  await writeFile(marker,'dotmorn-desktop-interop-v1',{flag:'wx'});
  git('init','--quiet','--template=');
  git('add','--',...records.map(([file])=>file));
}else{
  assert.equal(await readFile(marker,'utf8'),'dotmorn-desktop-interop-v1');
  assert.equal(await realpath(root),root);
}
await native(async({invoke,profile})=>{
  for(const [file,bytes] of records)assert.deepEqual(await readFile(path.join(root,file)),bytes);
  for(const term of action==='create'?['在手机上打开']:['在手机上打开','另一端回复','桌面首端写入']){
    let result;
    for(let i=0;i<180;i++){
      result=await invoke('work:query',term,'','正文','',40);
      if(result.total===1)break;
      await wait(100);
    }
    assert.equal(result.total,1,term);
  }
  if(action==='create'){
    assert.equal((await invoke('vault:create',sent.slice(0,-3),windows)).path,sent);
    assert.equal(await readFile(path.join(root,sent),'utf8'),windows);
    git('add','--',sent);
  }else{
    assert.equal((await invoke('vault:read','回复.md')).text,linux);
    assert.equal((await invoke('vault:read',sent)).text,windows);
    const tasks=await invoke('knowledge:tasks',root);
    assert.ok(tasks.some(t=>t.text.includes('另一端回复')&&t.completed));
  }
  assert.equal(git('diff','--no-ext-diff','--name-only','--'),'', 'unexpected line ending changes');
  assert.equal((await readdir(path.join(profile,'index-rust'),{recursive:true})).filter(p=>p.endsWith('.sqlite')).length,1);
},async({profile})=>writeFile(path.join(profile,'workspace.json'),JSON.stringify({root})));
console.log('PASS Windows '+action+', six byte-exact assets, local index, Git tracked files unchanged');
