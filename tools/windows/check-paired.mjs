// No installation, registry changes, personal notes or shared browser profiles.
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';

assert.equal(process.platform,'win32');
const script=resolve('apps/desktop/scripts/native-index.mjs');
const app=resolve(process.argv[2]);
async function run(){
  const root=mkdtempSync(join(tmpdir(),'dotmorn-pair-'));
  const cwd=join(root,'a','b');
  mkdirSync(join(root,'.verify'));
  mkdirSync(cwd,{recursive:true});
  const ok=await new Promise(done=>{
    const child=spawn(process.execPath,[script,app],{cwd,windowsHide:true,stdio:'inherit',timeout:150000});
    child.once('exit',code=>done(code===0));
    child.once('error',()=>done(false));
  });
  // Only the isolated test's own logs and fixture files live under root.
  rmSync(root,{recursive:true,force:true,maxRetries:6,retryDelay:250});
  return ok;
}
let passed=0;
for(let n=0;n<6;n++){
  const batch=await Promise.all([run(),run()]);
  passed+=batch.filter(Boolean).length;
  console.log('Simultaneous index round',n+1,'of 6, cumulative passes',passed);
}
assert.equal(passed,12);
console.log('PASS simultaneous search, highlighting, edit, undo, disk content and exit: 12 out of 12');
