import {eventually} from './eventually.mjs';
// Tauri debug test. Keys exist in memory only. No installation or external network.
import {native} from './native-harness.mjs';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const bytes=Buffer.alloc(2500000,0x61);
const versions=['1.1.0','1.2.0-beta.1'];
const digest=createHash('sha256').update(bytes).digest('hex');
const name=v=>'DotMorn-One-'+v+'-win-x64.exe';
const manifest=v=>Buffer.from(JSON.stringify({product:'DotMorn One',runtime:'tauri',version:v,schemaVersion:2,minSupportedVersion:'0.14.0',channel:v.includes('-')?'preview':'stable',date:'2026-12-26',notes:'临时测试包',
  platforms:{'windows-x64':{assets:[{type:'portable',name:name(v),size:bytes.length,sha256:digest}]}}}));
let fault='signature';
const offsets=[];
const paths=[];
const server=createServer(async(req,res)=>{
 paths.push(req.url);
 if(fault==='limit'){res.writeHead(429,{'Retry-After':'120'});res.end();return}
 if(fault==='denied'){res.writeHead(403);res.end();return}
 if(req.url==='/releases'){
   res.end(JSON.stringify(versions.map(v=>({tag_name:'v'+v,draft:false,prerelease:v.includes('-'),assets:[{name:'dotmorn-one.json'}]}))));return;
 }
 const latest=req.url.startsWith('/latest/download/');
 if(latest && fault==='missing'){res.writeHead(404);res.end();return}
 const [,tag,file]=req.url.replace('/latest/download/','/v'+versions[0]+'/').split('/'),v=tag.slice(1);
 if(!versions.includes(v)){res.writeHead(404);res.end();return}
 if(file==='dotmorn-one.json'){res.end(manifest(v));return}
 if(file==='dotmorn-one.json.sig'){
   const sig=sign(null,manifest(v),privateKey);if(fault==='signature')sig[0]^=1;
   res.end(sig);return;
 }
 if(file!==name(v)){res.writeHead(404);res.end();return}
 const [,start,end]=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
 const from=Number(start),last=end?Number(end):bytes.length-1;
 offsets.push(from);
 res.writeHead(206,{'Content-Range':'bytes '+from+'-'+last+'/'+bytes.length,'Content-Length':last-from+1});
 for(let i=from;i<=last&&!res.destroyed;i+=65000){
   const b=Buffer.from(bytes.subarray(i,Math.min(i+65000,last+1)));if(fault==='hash')b[0]^=1;
   res.write(b);if(!end&&fault==='pause')await sleep(30);
 }
 res.end();
});
server.listen(0,'127.0.0.1');await once(server,'listening');
process.env.DOTMORN_TEST_UPDATES='http://127.0.0.1:'+server.address().port;
process.env.DOTMORN_TEST_PUBLIC_KEY=publicKey.export({type:'spki',format:'pem'});
try{
 await native(async({p,invoke,profile,child,exe})=>{
  const command=(c,o)=>invoke('updates:command',c,o);
  assert.equal((await command('status')).kind,'portable');
  await command('configure',{mode:'manual'});
  const bad=await command('check');assert.equal(bad.stage,'failed');assert.match(bad.message,/签名/);
  assert.equal(bad.checked,0);assert.ok(bad.attempted>0);
  assert.deepEqual(paths.splice(0),['/latest/download/dotmorn-one.json','/latest/download/dotmorn-one.json.sig']);
  fault='denied';
  const denied=await command('check');assert.match(denied.message,/拒绝/);assert.equal(denied.limitedUntil,0);
  assert.equal(paths.splice(0).length,1);
  fault='missing';
  const recovered=await command('check');assert.equal(recovered.release.version,versions[0]);
  assert.ok(recovered.checked>0);assert.equal(recovered.retryAt,0);
  assert.deepEqual(paths.splice(0),['/latest/download/dotmorn-one.json','/releases','/v1.1.0/dotmorn-one.json','/v1.1.0/dotmorn-one.json.sig']);
  fault='hash';
  const clean=await command('check');assert.equal(clean.release.version,versions[0]);
  const broken=await command('download');assert.equal(broken.stage,'failed');assert.match(broken.message,/校验/);
  fault='pause';
  const active=command('download');
  await eventually(p,async()=>{const s=await window.__TAURI_INTERNALS__.invoke('updates_command',{request:{op:'command',args:['status']}});return s.stage==='downloading'&&s.bytes>0});
  await command('pause');assert.equal((await active).stage,'paused');
  fault='';
  const ready=await command('download');assert.equal(ready.stage,'ready');assert.ok(offsets.at(-1)>0);
  assert.equal((await command('later')).stage,'deferred');
  assert.equal((await command('show')).stage,'ready');
  const pkg=path.join(profile,'updates-tauri',versions[0],name(versions[0]));
  assert.deepEqual(await readFile(pkg),bytes);
  await writeFile(pkg,Buffer.alloc(bytes.length,0x62));
  // WebView2 page activation alone need not focus the native window.
  // Only bring the validated test child to the front. Keep the real install
  // checks (including the foreground requirement) enabled during this test.
  const assertBlocked=async reason=>{
    for(let attempt=0;attempt<3;attempt++){
      assert.equal(child.exitCode,null);
      // Exercise the real single-instance restore path. The hidden test launch
      // may leave WebView2 visible without giving its host keyboard focus.
      execFileSync(exe,[],{windowsHide:true,timeout:10000,env:{...process.env,
        DOTMORN_PROFILE:profile,WEBVIEW2_USER_DATA_FOLDER:path.join(path.dirname(profile),'wake')}});
      await p.bringToFront();
      execFileSync('powershell.exe',['-NonInteractive','-NoProfile','-Command',
        '$p=Get-Process -Id '+child.pid+' -ErrorAction Stop; if ($p.Path -ne $env:TEST_EXECUTABLE) { throw "Wrong test child" }; '+
        '[void](New-Object -ComObject WScript.Shell).AppActivate($p.Id)'],
        {env:{...process.env,TEST_EXECUTABLE:exe},windowsHide:true,timeout:8000});
      await sleep(180);
      try{
        await assert.rejects(command('install'),reason);
        return;
      }catch(e){
        if(attempt===2||!String(e.actual).includes('请在主窗口确认安装'))throw e;
      }
    }
  };
  await assertBlocked(/校验失败/);
  await command('configure',{channel:'preview',mode:'automatic'});
  const preview=await command('check');assert.equal(preview.release.version,versions[1]);assert.equal(preview.stage,'ready');
  await assertBlocked(/开发/);
  const probes=await invoke('network:test',{mode:'auto',proxy:'',bypassLocal:true});
  assert.equal(probes.length,2);assert.ok(probes.every(x=>x.ok));
  await assert.rejects(invoke('about:check',process.env.DOTMORN_TEST_UPDATES),/HTTPS/);
  await command('later');await command('configure',{channel:'stable',mode:'manual'});await command('check');
  await command('ignore');assert.equal((await command('status')).ignored,versions[0]);
  await command('ignore');assert.equal((await command('status')).ignored,'');
  assert.equal((await command('status')).history.length,1);
  const checked=(await command('status')).checked;
  fault='limit';paths.length=0;
  const limited=await command('check');assert.match(limited.message,/受限/);
  assert.equal(limited.checked,checked);assert.ok(limited.limitedUntil>Date.now()+110000);
  await assert.rejects(command('check'),/受限/);
  await assert.rejects(invoke('network:test',{mode:'auto',proxy:'',bypassLocal:true}),/受限/);
  assert.deepEqual(paths,['/latest/download/dotmorn-one.json']);
 });
}finally{server.closeAllConnections();server.close()}
console.log('PASS: Ed25519 rejection, SHA256, pause/resume, install recheck, stable/preview, network and debug guard');
