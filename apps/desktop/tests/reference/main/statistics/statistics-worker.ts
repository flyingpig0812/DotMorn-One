import {parentPort,workerData} from 'node:worker_threads';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {Vault} from '../vault.ts';
import {apply,openStore,report,type Input} from './store.ts';
import {ensureFolder,statsPath,type Change} from './journal.ts';

export async function run(profile:string,root:string,input?:Input){
  const dir=statsPath(profile,root);
  await ensureFolder(dir);
  const db=openStore(dir);
  try{
    for(const name of (await fs.readdir(dir)).sort()){
      if(!/^\d+-[a-f0-9-]+\.(pending|ready)$/.test(name))continue;
      const file=path.join(dir,name);
      try{
        const info=await fs.lstat(file);
        if(!info.isFile()||info.nlink!==1)throw Error();
        const change:Change=JSON.parse(await fs.readFile(file,'utf8'));
        if(name.endsWith('.pending')){
          if(Date.now()-info.mtimeMs<10000)continue;
          const vault=await Vault.open(root);
          if(vault.root!==root||(await vault.read(change.file))?.revision!==change.revision){
            if(input)input.warning=true;continue;
          }
        }
        apply(db,change);
        await fs.unlink(file);
      }catch(e){
        if((e as NodeJS.ErrnoException).code!=='ENOENT'){
          if(input)input.warning=true;
          break;
        }
      }
    }
    return input?report(db,input):null;
  }finally{db.close()}
}
if(parentPort){
  const {profile,root,input}=workerData;
  run(profile,root,input).then(result=>parentPort!.postMessage(result));
}
