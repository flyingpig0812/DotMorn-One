import {eventually} from './eventually.mjs';
import {native} from './native-harness.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const name='中文测试',file=name+'.md',start='# 标题 🚀\n\n测试原文\n';
await native(async({p,invoke,root})=>{
  await p.getByText(name,{exact:true}).first().click();
  const editor=p.locator('.primary-group .cm-content').first();
  await editor.waitFor();
  await editor.click();await p.keyboard.press('Control+End');
  await p.keyboard.insertText('新增段落 🎉');await p.keyboard.press('Control+s');
  await eventually(p,async path=>{
    const n=await window.__TAURI_INTERNALS__.invoke('vault_command',{request:{op:'read',args:[path]}});
    return n.text.includes('新增段落');
  },file);
  assert.equal(await readFile(path.join(root,file),'utf8'),start+'新增段落 🎉');
  const n=await invoke('vault:read',file);
  const extra=await invoke('vault:create','版本冲突','初始');
  await writeFile(path.join(root,extra.path),'外部版本');
  const conflict=await invoke('vault:save',extra.path,'内部版本',extra.note.revision,root);
  assert.equal(conflict.ok,false);assert.equal(conflict.current.text,'外部版本');
  assert.ok(n.revision.length===64);
  const snapshots=await invoke('work:backups',root,{kind:'list'});
  assert.ok(snapshots.info.list.length>=1);
  await invoke('files:trash',root,extra.path);
  const [item]=await invoke('files:list-trash',root);
  assert.equal(item.path,extra.path);
  await invoke('files:restore-trash',root,item.id);
  assert.equal((await invoke('vault:read',extra.path)).text,'外部版本');
  await assert.rejects(invoke('vault:read','../outside.md'));
},async({profile,root})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,file),start);
});
console.log('PASS: native vault, real CodeMirror save, conflicts, history, recycle & restore');
