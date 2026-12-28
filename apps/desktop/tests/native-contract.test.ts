// Routing inventory, not a substitute for the behavioral suites. Check the
// actual native handler strata, excluding Electron source and tests.
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const load=(p:string)=>readFileSync(path.join(root,p),'utf8');
const rs=(p:string)=>readdirSync(path.join(root,p),{recursive:true,encoding:'utf8'})
  .filter(f=>f.endsWith('.rs')).map(f=>load(path.join(p,f))).join('\n');
const fixture=JSON.parse(load('apps/desktop/tests/fixtures/platform-v0131.json'));
const main=load('apps/desktop/src-tauri/src/lib.rs');
const shell=rs('apps/desktop/src-tauri/src'),core=rs('crates/dotmorn-core/src');
const native=shell+core+rs('crates/dotmorn-index/src')+rs('crates/dotmorn-sync/src')+rs('crates/dotmorn-vault/src');
const adapter=load('apps/desktop/src/platform/tauri.ts')+load('apps/desktop/src/platform/tauri-documents.ts');
test('native transport has a dispatch route for each 0.13.1 call and event',()=>{
  const commands=new Set(Array.from(main.matchAll(/(\w+)_command\s*=>\s*"([^"]+)"/g),m=>m[2]));
  for(const route of fixture.requests as string[]){
    const [domain,operation]=route.split(':');
    if(domain==='window'){assert.ok(adapter.includes("'"+route+"'"),route);continue}
    assert.ok(commands.has(domain),route+' has no Tauri command');
    if(adapter.includes("'"+route+"'"))continue;
    const handlers=domain==='git'?rs('crates/dotmorn-sync/src/git'):domain==='tray'?shell:native;
    assert.ok(handlers.includes(JSON.stringify(operation)),route+' is missing a handler');
  }
  for(const event of fixture.events){
    assert.ok(native.includes(JSON.stringify(event))||adapter.includes("'"+event+"'"),event+' is not emitted');
  }
  for(const event of fixture.send)assert.ok(adapter.includes("'"+event+"'"),event);
  assert.match(main,/window\.label\(\)\s*!=\s*"main"/);
  assert.ok(!adapter.includes('window.require')&&!adapter.includes('window.electron'));
});
test('web renderer has no direct Node or Electron imports',()=>{
  const dir=path.join(root,'apps/desktop/src/renderer');
  for(const name of readdirSync(dir,{recursive:true,encoding:'utf8'}).filter(f=>/\.tsx?$/.test(f))){
    const ts=readFileSync(path.join(dir,name),'utf8');
    assert.doesNotMatch(ts,/from\s+['"](?:node:|electron['"])|\bwindow\.(?:desktop|require|electron)\b/,name);
  }
});
