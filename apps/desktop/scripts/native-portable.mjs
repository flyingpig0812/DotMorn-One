// Repeat the mobile corpus round-trip with two independent Windows profiles.
import {native} from './native-harness.mjs';
import {mockStorage} from './sync-fixture.ts';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const rows=JSON.parse(await readFile(new URL('../../../tests/fixtures/portable.json',import.meta.url),'utf8'));
const files=Object.entries(rows).map(([file,data])=>[file,typeof data==='string'?Buffer.from(data):Buffer.from(data.base64,'base64')]);
assert.equal(files.length,6);
const server=await mockStorage();
try {
  for(const upload of [true,false]){
    await native(async({root,invoke})=>{
      const run=async(kind,props={})=>{
        const result=await invoke('sync:run',root,{kind,...props});
        assert.ok(!result.error,kind+' '+result.message);
        return result;
      };
      const config={...(await run('status')).config,provider:'webdav',endpoint:server.endpoint+'/dav',
        username:'loopback',auto:false,startup:false};
      const prefs={config,keys:{password:randomUUID()}};
      await run('configure',prefs);
      if(upload)await run('mkdir',prefs);
      const {plan}=await run('preview');
      assert.equal(plan.changes.length,files.length);
      await run('apply',{id:plan.id});
      assert.equal((await run('preview')).plan.changes.length,0);
      for(const [file,data] of files){
        assert.deepEqual(server.files.get('DotMorn-One/'+file),data,file+' (remote)');
        assert.deepEqual(await readFile(path.join(root,file)),data,file+' (local)');
      }
      // Confirm both the sending and receiving copy are searchable after sync.
      let results;
      for(let pass=0;pass<150;pass++){
        results=await invoke('work:query','在手机上打开','','正文','',40);
        if(results.total===1)break;
        await delay(100);
      }
      assert.equal(results.total,1);
      await run('forget');
    },async({root,profile})=>{
      await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
      if(upload)for(const [file,data] of files){
        const dest=path.resolve(root,file);
        assert.ok(dest.startsWith(root+path.sep));
        await mkdir(path.dirname(dest),{recursive:true});
        await writeFile(dest,data);
      }
    });
  }
  console.log('PASS Windows portable corpus: two isolated profiles, six files byte-exact over WebDAV, indexed, no pending differences');
}finally{
  server.close();
}
