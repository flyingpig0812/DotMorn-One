import {nativeSequence} from './native-harness.mjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const byName=(p,name)=>p.getByRole('button',{name,exact:true}).first();
const old=profile=>path.join(profile,'test-appdata','MyNode');
async function openSettings(p){
 await byName(p,'设置').click();
 await p.getByText('偏好迁移',{exact:true}).click();
 await p.locator('.dm-migration').waitFor();
}
await nativeSequence([
 async({p,invoke})=>{
   assert.equal(await invoke('work:profile-id'),'');
   await openSettings(p);
   await byName(p,'预览迁移').click();
   await p.getByText('我已关闭旧版应用，并备份笔记',{exact:true}).waitFor();
   assert.ok(await byName(p,'创建迁移副本').isDisabled());
   await p.locator('.dm-migration input[type=checkbox]').check();
   await byName(p,'创建迁移副本').click();
   await p.getByText(/已准备好配置切换/).waitFor();
   assert.equal(await invoke('work:profile-id'),'');
   await p.keyboard.press('Escape');
 },
 async({p,profile,invoke})=>{
   assert.notEqual(await invoke('work:profile-id'),'');
   assert.equal(await invoke('appearance:get'),'lavender');
   await p.locator('[data-item="迁移示例.md"]').waitFor();
   assert.equal((await invoke('work:profiles','status')).source,'MyNode');
   await openSettings(p);
   await byName(p,'切回上一份配置').click();
   await p.locator('.dm-migration input[type=checkbox]').check();
   await byName(p,'确认切回').click();
   await p.getByText(/已准备好配置切换/).waitFor();
   assert.equal((await readFile(path.join(old(profile),'appearance.json'),'utf8')),'{"theme":"lavender"}');
   await p.keyboard.press('Escape');
 },
 async({invoke,profile,root})=>{
   assert.equal(await invoke('work:profile-id'),'');
   assert.equal(await invoke('appearance:get'),'light');
   assert.equal((await invoke('about:details')).profile,profile);
   assert.equal(await readFile(path.join(root,'迁移示例.md'),'utf8'),'不会回滚笔记');
   assert.ok((await invoke('work:profiles','status')).rollback);
 }
],async({profile,root})=>{
  const source=old(profile);await mkdir(source,{recursive:true});
  await writeFile(path.join(profile,'appearance.json'),'{"theme":"light"}');
  await writeFile(path.join(source,'appearance.json'),'{"theme":"lavender"}');
  await writeFile(path.join(source,'tray.json'),'{"enabled":false}');
  await writeFile(path.join(source,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'迁移示例.md'),'不会回滚笔记');
});
console.log('PASS: preview and confirmation in settings, restart into a copy, switch back on third launch');
