// Opt-in Windows desktop regression. No feed, real signing keys or existing
// installations are used. The one-run private key never leaves this process.
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {appendFile,cp,copyFile,readFile,writeFile,readdir,stat,mkdtemp,realpath,rm,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {nativeSequence} from './native-harness.mjs';

assert.equal(process.platform,'win32');
assert.equal(process.arch,'x64');
const desktop=path.resolve(import.meta.dirname,'..');
process.chdir(desktop);
const project=path.resolve(desktop,'../..');
const read=async file=>JSON.parse(await readFile(file,'utf8'));
const hash=async file=>createHash('sha256').update(await readFile(file)).digest('hex');
const {version}=await read(path.join(desktop,'package.json'));
const bridge = process.argv.includes('--from-0140');
const previous=bridge?'0.14.0':'0.0.1';
if(bridge) assert.equal(version,'0.14.1');
assert.match(version,/^\d+\.\d+\.\d+$/);
const source=path.join(desktop,'src-tauri');
assert.equal((await read(path.join(source,'tauri.conf.json'))).version,version);
const companion=path.resolve(project,process.env.CARGO_TARGET_DIR||'target','release/dotmorn-mcp.exe');
const notices=path.join(desktop,'build/native-notices.txt');
for(const file of [companion,notices,path.join(desktop,'dist-tauri/index.html')]){
  assert.ok((await stat(file)).isFile(),'Run npm run package:windows first');
}

const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const build=path.join(project,'.verify/upgrade-target');
const tmp=await realpath(await mkdtemp(path.join(tmpdir(),'dm-upgrade-')));
const workspace=path.join(tmp,'workspace');
const old=path.join(tmp,'v-old.exe'), fresh=path.join(tmp,'v-new.exe');
const product='DotMorn-One-'+version+'-win-x64';
const zip=path.join(tmp,product+'.zip');
const marker='DotMorn One Tauri '+version+'\n';
const checkName='迁移前的本地配置 ✅';

async function compile(){
  // Use only application sources and the already built page. A distinct Cargo
  // target keeps the production binary and its embedded trust root unchanged.
  for(const name of ['crates','apps/mcp-server','apps/desktop/src-tauri','apps/desktop/dist-tauri']){
    await cp(path.join(project,name),path.join(workspace,name),{
      recursive:true,
      filter:file=>!['.git','gen','target','node_modules','build','.gradle','Pods','DerivedData'].includes(path.basename(file))
    });
  }
  const manifest=await readFile(path.join(project,'Cargo.toml'),'utf8');
  const lock=await readFile(path.join(project,'Cargo.lock'),'utf8');
  const config=await read(path.join(source,'tauri.conf.json'));
  for(const [v,out] of [[previous,old],[version,fresh]]){
    console.log('Compiling isolated update test',v);
    // Use the released updater for the first launch instead of emulating its parser.
    if (bridge) {
      for (const file of ['verify.rs','network.rs','lib.rs']) {
        const relative='crates/dotmorn-update/src/'+file;
        const bytes=v===previous
          ? execFileSync('git',['show','dd044b377d168c76d30dbf068c8b9df4424f12d8:'+relative],{cwd:project,windowsHide:true})
          : await readFile(path.join(project,relative));
        await writeFile(path.join(workspace,relative),bytes);
      }
    }
    const workspaceManifest=manifest.replace('version = "'+version+'"','version = "'+v+'"');
    const workspaceLock=lock.replace(/(name = "(?:dotmorn-[a-z-]+|tauri-plugin-vault-access)"\r?\nversion = ")([^"]+)"/g,
      (_,key,original)=>{ assert.equal(original,version);return key+v+'"' });
    await writeFile(path.join(workspace,'Cargo.toml'),workspaceManifest);
    await writeFile(path.join(workspace,'Cargo.lock'),workspaceLock);
    await writeFile(path.join(workspace,'apps/desktop/src-tauri/tauri.conf.json'),JSON.stringify({...config,version:v}));
    const env={
      ...process.env,CARGO_TARGET_DIR:build,CARGO_NET_OFFLINE:'true',
      DOTMORN_UPDATE_PUBLIC_KEY:publicKey.export({type:'spki',format:'pem'}).toString(),
      DOTMORN_MCP_BIN:companion,DOTMORN_NOTICES:notices
    };
    execFileSync('cargo',['build','--locked','--offline','--release','-p','dotmorn-one','--features','custom-protocol'],
      {cwd:workspace,windowsHide:true,stdio:'inherit',env});
    await copyFile(path.join(build,'release/dotmorn-one.exe'),out);
  }
  assert.notEqual(await hash(old),await hash(fresh));
  const entries=path.join(tmp,'zip-payload');
  await mkdir(entries);
  await copyFile(fresh,path.join(entries,'DotMorn One.exe'));
  await writeFile(path.join(entries,'RELEASE.txt'),marker);
  execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',
    '[System.IO.Compression.ZipFile]::CreateFromDirectory($env:UPGRADE_TEST_INPUT,$env:UPGRADE_TEST_OUTPUT)'],
    {windowsHide:true,stdio:'inherit',env:{...process.env,UPGRADE_TEST_INPUT:entries,UPGRADE_TEST_OUTPUT:zip}});
}
async function until(check,label){
  const deadline=performance.now()+30000;
  while(performance.now()<deadline){
    if(await check())return;
    await delay(100);
  }
  throw Error(label);
}
async function scenario(kind,corrupt=false){
  const test=path.join(tmp,kind+(corrupt?'-bad':'-ok'));
  const oldHome=path.join(test,'临时版本');
  await mkdir(oldHome,{recursive:true});
  const archive=kind==='zip';
  const exe=path.join(oldHome,'DotMorn One.exe');
  await copyFile(old,exe);
  if(archive)await writeFile(path.join(oldHome,'RELEASE.txt'),'DotMorn One Tauri '+previous+'\n');
  const next=archive?path.join(test,product,'DotMorn One.exe'):exe;
  const src=archive?zip:fresh;
  const asset={name:product+(archive?'.zip':'.exe'),size:(await stat(src)).size,sha256:await hash(src)};
  const manifest=Buffer.from(JSON.stringify(bridge ? {
    product:'DotMorn One',runtime:'tauri',version,arch:'x64',platform:'win32',
    date:'',notes:'过渡更新验证',assets:[asset],
  } : {product:'DotMorn One',runtime:'tauri',schemaVersion:2,minSupportedVersion:previous,channel:'stable',
    version,date:'',notes:'临时更新验证',platforms:{'windows-x64':{assets:[{type:kind,...asset}]}}}));
  const snapshot={version,raw:manifest.toString('base64'),signature:sign(null,manifest,privateKey).toString('base64')};
  const prefs={mode:'manual',backup:true,restart:false,channel:'stable'};
  const settings={name:checkName};
  const file='中文保存.md',original='# 仅限更新回归\r\n';
  let staged;
  const prepare=async({profile,root})=>{
    const dir=path.join(profile,'updates-tauri');
    await mkdir(path.join(dir,version),{recursive:true});
    staged=path.join(dir,version,asset.name);
    await copyFile(src,staged);
    await writeFile(path.join(dir,'state.json'),JSON.stringify({stage:'ready',current:previous,snapshot,prefs}));
    await writeFile(path.join(profile,'fixture.json'),JSON.stringify(settings));
    await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
    await writeFile(path.join(root,file),original);
  };
  const status=invoke=>invoke('updates:command','status');
  async function first({p,profile,child,invoke,root}){
    const dir=path.join(profile,'updates-tauri');
    const dialog=p.getByRole('dialog',{name:'安装更新'});
    await dialog.waitFor();
    const s=await status(invoke);
    assert.equal(s.kind,kind);
    assert.equal(s.current,previous);
    assert.equal(s.stage,'ready');
    assert.equal(s.release.version,version);
    await dialog.getByText('稍后安装',{exact:true}).click();
    await until(async()=> (await status(invoke)).stage==='deferred','Could not defer');
    assert.equal(await hash(exe),await hash(old));
    // The user can decline, continue editing and explicitly reopen the dialog.
    await p.locator('[data-item="'+file+'"]').first().click();
    const editor=p.locator('.primary-group .cm-content').first();
    await editor.waitFor();
    await editor.click();
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText('保留正文');
    await until(async()=>{
      const j=(await invoke('library:jobs','',Number.MAX_SAFE_INTEGER)).job;
      return !['进行中','已暂停'].includes(j.state);
    },'Index did not settle');
    await invoke('updates:command','show');
    await dialog.waitFor();
    if(corrupt)await appendFile(staged,Buffer.from([1]));
    await p.bringToFront();
    // CDP selects the tab but cannot guarantee Windows foreground focus.
    // Activate only the process created by this scenario. Keep the real
    // native foreground check enabled for both corrupted and valid packages.
    execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',
      '(New-Object -ComObject WScript.Shell).AppActivate('+child.pid+')'],{windowsHide:true});
    await until(()=>p.evaluate(()=>document.hasFocus()),'Isolated upgrade window did not receive focus');
    await dialog.getByText('立即安装',{exact:true}).click();
    const foregroundError=dialog.getByText('请在主窗口确认安装',{exact:true});
    if(corrupt){
      await until(async()=>{
        if(await foregroundError.isVisible())throw Error('The test desktop did not grant foreground access. Installation was blocked.');
        return (await status(invoke)).stage==='failed';
      },'Corrupted update was not rejected');
      assert.equal(child.exitCode,null);
      assert.equal(await hash(exe),await hash(old));
      assert.deepEqual(await readdir(dir).then(a=>a.sort()),[version,'state.json'].sort());
      assert.ok((await readFile(path.join(root,file),'utf8')).includes('保留正文'));
      console.log('PASS changed package blocked, application alive, editor changes preserved');
      return;
    }
    await until(()=>child.exitCode!==null,'Original application did not exit after confirmation');
    assert.equal(child.exitCode,0);
    const jobs=(await readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()&&e.name!==version);
    assert.equal(jobs.length,1);
    const work=path.join(dir,jobs[0].name);
    let result;
    await until(async()=>{
      try{ result=await read(path.join(work,'result.json'));return true }
      catch(e){if(e.code!=='ENOENT')throw e;return false}
    },'Updater did not complete');
    assert.deepEqual(result,{installed:true,version});
    assert.deepEqual(await read(path.join(work,'configuration/fixture.json')),settings);
    assert.equal(await hash(next),await hash(fresh));
    assert.equal(await hash(archive?exe:path.join(work,'previous.exe')),await hash(old));
    assert.equal(await readFile(path.join(root,file),'utf8'),original+'保留正文');
  }
  async function second({p,invoke,profile,root}){
    const s=await status(invoke);
    assert.equal(s.current,version);
    assert.equal(s.kind,kind);
    assert.equal(s.stage,'completed');
    assert.equal(s.history[0].from,previous);
    assert.equal(s.history[0].to,version);
    assert.equal(s.history[0].error,'');
    await p.getByRole('button',{name:'开始使用',exact:true}).click();
    await until(async()=> (await status(invoke)).stage==='idle','Missing update acknowledgment');
    assert.equal(await readFile(path.join(root,file),'utf8'),original+'保留正文');
    assert.deepEqual(await read(path.join(profile,'fixture.json')),settings);
    console.log('PASS',kind,'confirmation, independent helper, original backup, new program, history and note bytes');
  }
  await nativeSequence(corrupt?[first]:[first,second],prepare,i=>i===0?exe:next);
}
try{
  await compile();
  await scenario('portable',true);
  await scenario('portable');
  await scenario('zip');
}finally{
  // tmp is always a new, process-owned directory. The Cargo build cache is reused.
  await rm(tmp,{recursive:true,force:true,maxRetries:10,retryDelay:500});
}
