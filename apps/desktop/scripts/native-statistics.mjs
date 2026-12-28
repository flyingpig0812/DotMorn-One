import {native} from './native-harness.mjs';
import {fixture,checkStatistics} from './statistics-parity.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

await native(async({p,invoke,root})=>{
  for(let i=0;i<150&&(await invoke('library:jobs','',Number.MAX_SAFE_INTEGER))?.job?.state!=='已完成';i++)await delay(100);
  const tasks=()=>invoke('knowledge:tasks',root);
  assert.equal((await tasks()).length,3);
  await checkStatistics(p,async completed=>{
    const task=(await tasks()).find(item=>item.text==='active');
    assert.ok(task,'active task is missing');
    return invoke('knowledge:set-task',{...task,root,completed});
  });
},async({profile,root})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,'a.md'),fixture());
});
console.log('PASS: native statistics, filters, themes, drawer, completion and undo');
