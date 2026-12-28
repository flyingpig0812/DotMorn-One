import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {History} from './reference/main/history.ts';
import {Vault} from './reference/main/vault.ts';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {cache,cachePath,clearCache} from './reference/main/index-cache.ts';
import {parse} from './reference/main/knowledge-index.ts';
import {defaults,preferences,exclusions} from '../src/shared/scan-rules.ts';
import {loadPrefs,storePrefs} from './reference/main/index-settings.ts';

async function setup(t:TestContext){
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'dotmorn-one-index-'));
  t.after(()=>fs.rm(profile,{recursive:true,force:true}));
  const root=path.join(profile,'A'),file=cachePath(profile,root);
  return {profile,root,file,open:(write=true)=>cache(profile,root,write)};
}
const note=(text:string,stamp='1')=>parse('a.md',{text,revision:stamp},stamp);

test('fresh database, concurrent reader, literal Chinese, edits and pruning',async t=>{
  const {open,profile,root}=await setup(t);
  assert.equal(await open(false),undefined);
  const w=(await open())!;
  w.write([note('中文测试 C# a"b')]);
  const r=(await open(false))!;
  try{
    for(const q of ['中文','中文测试','c#','a"b'])assert.equal(r.matches(q)?.get('a.md'),'1');
    w.write([note('new text','2')]);
    assert.equal(r.matches('中文测试')?.size,0);
    assert.equal(r.get('a.md','2')?.text,'new text');
    w.prune(new Set());
    assert.equal(r.matches('new')?.size,0);
  }finally{r.close();w.close()}
  clearCache(profile,root);
  assert.equal(await open(false),undefined);
  (await open())!.close();
});
test('upgrade v38, repair missing FTS table, preserve newer version',async t=>{
  const {open,file}=await setup(t);
  await fs.mkdir(path.dirname(file),{recursive:true});
  const db=new DatabaseSync(file);
  db.exec(await fs.readFile(new URL('../../../docs/database/0.38-index.sql',import.meta.url),'utf8'));
  db.close();
  const w=(await open())!;
  w.write([note('existing')]);w.close();
  const d=new DatabaseSync(file);
  assert.equal(d.prepare('PRAGMA user_version').get()?.user_version,39);
  d.exec('DROP TABLE terms');d.close();
  const repaired=(await open())!;
  assert.equal(repaired.matches('existing')?.size,1);repaired.close();
  const newer=new DatabaseSync(file);newer.exec('PRAGMA user_version=99');newer.close();
  await assert.rejects(open(),/不兼容/);
  const check=new DatabaseSync(file,{readOnly:true});
  assert.equal(check.prepare('PRAGMA user_version').get()?.user_version,99);check.close();
});
test('quarantine only managed corruption, leave unknown files alone',async t=>{
  const {open,file,profile,root}=await setup(t);
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.writeFile(file,'unknown');
  await assert.rejects(open());
  assert.throws(()=>clearCache(profile,root));
  assert.equal(await fs.readFile(file,'utf8'),'unknown');
  await fs.unlink(file);
  (await open())!.close();
  await fs.writeFile(file,'broken');
  (await open())!.close();
  const folder=(await fs.readdir(path.dirname(file))).find(s=>s.startsWith('recovery-'))!;
  assert.equal(await fs.readFile(path.join(path.dirname(file),folder,'index.sqlite'),'utf8'),'broken');
});
test('vault settings and exclusion boundaries',async t=>{
  const {profile,root}=await setup(t);
  const other=path.join(profile,'B');
  const p=preferences({...defaults,custom:['Code/History','**/_build_*','Projects/**/dist']});
  await storePrefs(profile,root,p);
  assert.deepEqual(await loadPrefs(profile,root),p);
  assert.deepEqual(await loadPrefs(profile,other),defaults);
  assert.notEqual(cachePath(profile,root),cachePath(profile,other));
  const skip=exclusions(p);
  for(const dir of ['Code/History','a/.git','a/node_modules','_build_x','x/_build_y','Projects/foo/dist'])assert.ok(skip(dir));
  for(const dir of ['Code/History2','bin','dist','a/node_modules2'])assert.ok(!skip(dir));
  assert.ok(!exclusions(defaults)('Code/History'));
  assert.throws(()=>preferences({custom:['../x']}));
});

test('read-only cache and atomic batch failure preserve the old note',async t=>{
  const {open,file}=await setup(t);
  const w=(await open())!;
  w.write([note('old')]);
  assert.throws(()=>w.write([note('new','2'),{...note('bad'),stamp:undefined}]));
  assert.equal(w.get('a.md','1')?.text,'old');
  w.close();
  await fs.chmod(file,0o444);
  try{
    await assert.rejects(open());
    const r=(await open(false))!;
    assert.equal(r.get('a.md','1')?.text,'old');r.close();
  }finally{await fs.chmod(file,0o600)}
});

test('cancel at a backup checkpoint before the manifest is committed',async t=>{
  const {profile,root}=await setup(t);
  await fs.mkdir(root);
  await fs.writeFile(path.join(root,'original.md'),'safe');
  const dest=path.join(profile,'archives');await fs.mkdir(dest);
  const history=await new History(await Vault.open(root),profile).init();
  await history.choose(dest);history.prefs.auto=true;
  await assert.rejects(history.automatic(async n=>{if(n>0)throw Error('cancel')}),/cancel/);
  assert.equal(history.prefs.last,0);
  assert.equal((await fs.readdir(dest,{recursive:true})).some(p=>p.endsWith('.json')),false);
  assert.equal(await fs.readFile(path.join(root,'original.md'),'utf8'),'safe');
});
