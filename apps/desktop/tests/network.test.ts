import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {configureNetwork,route,withUpdateNetwork,localAddress,updateError} from './reference/main/network.ts';
import {defaults,validateNetwork} from '../src/shared/network.ts';
import {defaults as sync} from '../src/shared/sync.ts';
import {connect} from './reference/main/sync/remote.ts';
import {transfer} from './reference/main/update-download.ts';
import {GitService} from './reference/main/git-service.ts';

test.afterEach(()=>configureNetwork(defaults,async()=>'DIRECT'));

test('代理校验及本地地址例外',async()=>{
  for(const proxy of ['https://proxy:443','http://127.0.0.1:80','socks5://[::1]:1080']){
    const prefs=validateNetwork({...defaults,mode:'custom',proxy});
    assert.equal(await route('https://example.com',prefs),proxy);
    assert.equal(await route('https://192.168.1.1',prefs),'');
  }
  for(const proxy of ['','http://proxy','http://u:p@host:80','http://host:0','socks5://host:65536','file://host:80','https://host:80/x']){
    assert.throws(()=>validateNetwork({...defaults,mode:'custom',proxy}));
  }
  for(const h of ['localhost','[::1]','[fe80::1]','[fd00::1]','[::ffff:c0a8:1]','172.31.2.3','10.0.0.1'])assert.ok(localAddress(h));
  for(const h of ['172.32.0.1','10.example.org','localhost.org'])assert.ok(!localAddress(h));
});

test('直连错误后切换系统代理，业务和证书错误不切换',async()=>{
  let resolved=0,calls=0;
  configureNetwork(defaults,async()=>{resolved++;return 'PROXY localhost:5555; DIRECT'});
  const messages:string[]=[];
  const work=(send:typeof fetch,signal:AbortSignal)=>send('https://github.com/',{signal});
  const response=await withUpdateNetwork('check',new AbortController().signal,work,m=>messages.push(m),async()=>{
    if(++calls===1)throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}});
    return new Response('ok');
  });
  assert.equal(await response.text(),'ok');
  assert.equal(calls,2);assert.equal(messages.length,1);assert.match(messages[0],/系统代理/);
  assert.ok(resolved>0);
  resolved=0;
  for(const e of [Error('更新签名无效'),Object.assign(Error(),{code:'ENOSPC'}),new TypeError('fetch failed',{cause:{code:'CERT_HAS_EXPIRED'}})]){
    await assert.rejects(withUpdateNetwork('download',new AbortController().signal,work,()=>assert.fail(),async()=>{throw e}),err=>err===e);
    assert.doesNotMatch(updateError(e),/fetch failed/);
  }
  assert.equal(resolved,0);
});

test('明确选择直连时不查询代理，用户取消后不重试',async()=>{
  const controller=new AbortController();
  let resolved=false;
  configureNetwork({...defaults,mode:'direct'},async()=>{resolved=true;return 'PROXY localhost:5555'});
  await assert.rejects(withUpdateNetwork('check',controller.signal,send=>send('https://github.com/'),()=>assert.fail(),async()=>{
    controller.abort();throw Object.assign(Error(),{code:'ECONNRESET'});
  }),{name:'AbortError'});
  assert.equal(resolved,false);
});

test('自动更新两条线路均失败才提示，强制直连不切换',async()=>{
  for(const mode of ['auto','direct'] as const){
    let lookups=0,calls=0;
    configureNetwork({...defaults,mode},async()=>{lookups++;return 'PROXY localhost:5555'});
    await assert.rejects(withUpdateNetwork('check',new AbortController().signal,send=>send('https://github.com/'),()=>{},async()=>{
      calls++;throw Object.assign(Error(),{code:'ECONNREFUSED'});
    }),mode==='auto'?/直连和系统代理均未成功/:/直连失败/);
    assert.equal(calls,3);
    assert.equal(lookups>0,mode==='auto');
  }
});

test('下载中断后通过代理按已有字节续传',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'dt-download-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file=path.join(root,'sample.part');
  configureNetwork(defaults,async()=>'PROXY localhost:5555');
  const notices:string[]=[];
  let count=0;
  await withUpdateNetwork('download',new AbortController().signal,(send,signal)=>
    transfer(file,'0.12.0',{name:'sample.exe',size:6,sha256:''},signal,()=>{},send),m=>notices.push(m),
    async(_,init)=>{
      if(++count===1)return new Response('abc');
      assert.equal(new Headers(init?.headers).get('Range'),'bytes=3-');
      return new Response('def',{status:206,headers:{'Content-Range':'bytes 3-5/6'}});
    });
  assert.equal(await (await import('node:fs/promises')).readFile(file,'utf8'),'abcdef');
  assert.equal(count,2);assert.match(notices[0],/系统代理/);
});

test('WebDAV、S3 和 Git 请求到达指定的临时 HTTP 代理',async t=>{
  const requests:string[]=[];
  const server=createServer((req,res)=>{
    requests.push(req.url!);
    res.writeHead(404);res.end();
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();server.close()});
  const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const proxy='http://127.0.0.1:'+addr.port;
  configureNetwork({...defaults,mode:'custom',proxy});
  const endpoint='http://storage.invalid';
  for(const provider of ['webdav','s3'] as const){
    const remote=await connect({...sync,provider,endpoint,bucket:'test-bucket'},{password:'fixture',access:'fixture'},new AbortController().signal);
    try{assert.equal(await remote.stat('hello.md'),undefined)}finally{remote.close()}
  }
  const root=await mkdtemp(path.join(tmpdir(),'dt-git-network-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await assert.rejects(new GitService(root).clone(endpoint+'/fixture.git'));
  assert.ok(requests.some(url=>url.startsWith(endpoint+'/DotMorn-One/hello.md')));
  assert.ok(requests.some(url=>url.startsWith(endpoint+'/test-bucket/DotMorn-One/hello.md')));
  assert.ok(requests.some(url=>url.startsWith(endpoint+'/fixture.git/info/refs')));
  const tunnels:string[]=[];
  server.on('connect',(req,socket)=>{tunnels.push(req.url!);socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')});
  await assert.rejects(new GitService(root).clone('https://storage.invalid/fixture.git'));
  assert.ok(tunnels.includes('storage.invalid:443'));
});
