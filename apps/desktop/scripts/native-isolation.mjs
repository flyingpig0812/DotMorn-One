// Two explicit test profiles must never share a single-instance mailbox.
import assert from 'node:assert/strict';
import path from 'node:path';
import {writeFile, realpath} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {native} from './native-harness.mjs';

const directories=[];
const prepare=name=>async({root,profile})=>{
  const id=createHash('sha256').update(await realpath(profile)).digest('hex').slice(0,24);
  const dir=path.join(process.env.APPDATA,'app.dotmorn.one.preview.test'+id);
  assert.equal(existsSync(dir),false);
  directories.push(dir);
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,name+'.md'),'# '+name);
};
await native(async first=>{
  await first.p.locator('[data-item="主库.md"]').waitFor();
  await native(async second=>{
    await second.p.locator('[data-item="独立库.md"]').waitFor();
    assert.notEqual(first.child.pid,second.child.pid);
    assert.equal(await second.p.locator('[data-item="主库.md"]').count(),0);
    assert.equal(await first.p.locator('[data-item="独立库.md"]').count(),0);
    for(const current of [first,second]){
      const {profile}=await current.invoke('about:details');
      assert.equal(path.resolve(profile),current.profile);
    }
  },prepare('独立库'));
  assert.equal(first.child.exitCode,null);
  assert.equal((await first.invoke('vault:read','主库.md')).text,'# 主库');
},prepare('主库'));
for(const dir of directories)assert.equal(existsSync(dir),false,'orphaned window-state directory');
console.log('PASS: independent profile windows, clean shutdown, closing one leaves the other usable');
