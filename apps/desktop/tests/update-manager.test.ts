import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {promises as fs} from 'node:fs';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {initial,filename,due,compare} from '../src/shared/update.ts';
import {transfer,selectRelease,authenticate} from './reference/main/update-download.ts';
import {Updates} from './reference/main/update-manager.ts';
const key=generateKeyPairSync('ed25519');
const pub=key.publicKey.export({type:'spki',format:'pem'}).toString();
const data='DotMorn One isolated sample',version='0.12.0';
const asset={name:filename(version,'setup'),size:data.length,sha256:createHash('sha256').update(data).digest('hex')};
const raw=Buffer.from(JSON.stringify({version,product:'DotMorn One',arch:'x64',platform:'win32',assets:[asset]}));
const sig=sign(null,raw,key.privateKey);
const row={draft:false,prerelease:false,tag_name:'v'+version};
const send:typeof fetch=async url=>{
 const target=String(url);
 if(target.endsWith('/latest'))return Response.json(row);
 if(target.endsWith('.json'))return new Response(raw);
 if(target.endsWith('.sig'))return new Response(sig);
 if(target.endsWith('.exe'))return new Response(data);
 throw Error('unexpected request');
};
async function setup(t:import('node:test').TestContext){
 const root=await fs.mkdtemp(path.join(tmpdir(),'dt-updates-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const u=new Updates(root,'0.11.0','setup',pub,()=>{},send);await u.init();
 return {u,root};
}
test('正式版跳过草稿及预发布版，禁止字符串比较版本号',()=>{
 const list=[row,{...row,tag_name:'v0.13.0-rc.1',prerelease:true},{...row,tag_name:'v2.0.0',draft:true}];
 assert.equal(selectRelease(list,'stable'),version);assert.equal(selectRelease(list,'preview'),'0.13.0-rc.1');
 assert.ok(compare('0.10.0','0.9.0')>0&&compare('0.13.0','0.13.0-rc.1')>0);
 assert.throws(()=>compare('bad','0.1.0'));
});
test('签名、产品、架构、安装类型及降级保护',()=>{
 const check=(value:Buffer,signature:Buffer)=>authenticate(value,signature,pub,'0.11.0','setup','stable',version);
 assert.equal(check(raw,sig).asset.name,asset.name);
 assert.throws(()=>check(Buffer.concat([raw,Buffer.from(' ')]),sig));
 assert.throws(()=>authenticate(raw,sig,pub,version,'setup','stable',version));
 assert.throws(()=>authenticate(raw,sig,pub,'0.11.0','zip','stable',version));
 for(const patch of [{product:'Other'},{arch:'ia32'},{platform:'linux'}]){
   const altered=Buffer.from(JSON.stringify({...JSON.parse(raw.toString()),...patch}));
   assert.throws(()=>check(altered,sign(null,altered,key.privateKey)));
 }
});
test('手动模式持久化，检查后等待下载，未确认不能安装',async t=>{
 const {u,root}=await setup(t);
 await u.command('configure',{mode:'manual',restart:false});
 const other=new Updates(root,'0.11.0','setup',pub,()=>{},send);await other.init();
 assert.equal(other.state.prefs.restart,false);
 assert.equal(due(other.state.prefs,0,Date.now(),true),false);
 assert.equal(due(initial,0,Date.now(),false),true);
 await other.command('check');assert.equal(other.state.stage,'available');
 await assert.rejects(other.install(async()=>async()=>{}));
 await other.command('download');assert.equal(other.state.stage,'ready');
 await other.command('later');await assert.rejects(other.install(async()=>async()=>{}));
 const restarted=new Updates(root,'0.11.0','setup',pub,()=>{},send);await restarted.init();
 assert.equal(restarted.state.stage,'ready');assert.equal(await fs.readFile(restarted.file,'utf8'),data);
});
test('自动下载完成后等待确认，安装前复核文件并拦截篡改',async t=>{
 const {u}=await setup(t);await u.command('check',undefined,true);
 assert.equal(u.state.stage,'ready');let invoked=false;
 await fs.writeFile(u.file,'tampered');
 await assert.rejects(u.install(async()=>async()=>{invoked=true}));
 assert.equal(invoked,false);assert.equal(u.state.stage,'failed');
});
test('阻止未保存时升级，明确确认后只启动一次，下一版记录升级成功',async t=>{
 const {u,root}=await setup(t);await u.command('check',undefined,true);
 await assert.rejects(u.install(async()=>{throw Error('草稿未保存')}));
 assert.equal(u.state.stage,'deferred');
 await u.command('show');let launches=0;
 await u.install(async()=>async()=>{launches++});assert.equal(launches,1);
 await assert.rejects(u.install(async()=>async()=>{launches++}));
 const next=new Updates(root,version,'setup',pub,()=>{},send);await next.init();
 assert.equal(next.state.stage,'completed');assert.equal(next.state.history[0].to,version);
});
test('断点续传核对偏移，服务器返回全量时从头写入，禁止跨站跳转',async t=>{
 const {root}=await setup(t);const file=path.join(root,'test.part');
 for(const full of [false,true]){
   await fs.writeFile(file,data.slice(0,3));
   await transfer(file,version,asset,new AbortController().signal,()=>{},async(_,options)=>{
     assert.equal(new Headers(options?.headers).get('range'),'bytes=3-');
     return full?new Response(data):new Response(data.slice(3),{status:206,headers:{'Content-Range':'bytes 3-'+(data.length-1)+'/'+data.length}});
   });
   assert.equal(await fs.readFile(file,'utf8'),data);
 }
 await assert.rejects(transfer(file,version,asset,new AbortController().signal,()=>{},async()=>Response.redirect('https://example.invalid/')),/非官方/);
});
test('自动下载切换手动模式会暂停，不触发安装',async t=>{
 const {u}=await setup(t);
 u.send=async(url,options)=>{
   if(!String(url).endsWith('.exe'))return send(url,options);
   await u.command('configure',{mode:'manual'});
   options?.signal?.throwIfAborted();throw Error('expected abort');
 };
 await u.command('check',undefined,true);assert.equal(u.state.stage,'paused');
 await u.command('cancel');assert.equal(u.state.stage,'available');
});
