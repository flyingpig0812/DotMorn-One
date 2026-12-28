// Optional client interoperability check for the isolated Windows harness.
// Do not inherit login tokens, the default Codex home, or the user's app server.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,realpath} from 'node:fs/promises';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';

export async function checkCodex(profile,file,companion,tools) {
  const binary=process.env.DOTMORN_TEST_CODEX;
  if(!binary)return;
  assert.ok(path.isAbsolute(binary));
  const home=path.join(profile,'test-home');
  const codex=path.join(home,'.codex');
  assert.equal(await realpath(file),await realpath(path.join(codex,'config.toml')));
  assert.ok((await realpath(companion)).startsWith((await realpath(profile))+path.sep));
  const temp=path.join(home,'tmp');
  await mkdir(temp,{recursive:true});
  const opts={
    cwd:home,windowsHide:true,
    env:{Path:process.env.Path,SystemRoot:process.env.SystemRoot,COMSPEC:process.env.ComSpec,
      LOCALAPPDATA:home,APPDATA:home,HOME:home,USERPROFILE:home,CODEX_HOME:codex,TEMP:temp,TMP:temp,
      NO_PROXY:'127.0.0.1,localhost',HTTPS_PROXY:'http://127.0.0.1:1',HTTP_PROXY:'http://127.0.0.1:1'}
  };
  const read=args=>execFileSync(binary,args,{...opts,timeout:20000,encoding:'utf8',stdio:['ignore','pipe','ignore']});
  const version=read(['--version']).trim().match(/\d+\.\d+\.\d+\S*/)?.[0];
  const registered=JSON.parse(read(['mcp','get','dotmorn-one','--json']));
  assert.equal(registered.enabled,true);
  assert.equal(registered.transport.command,companion);
  assert.deepEqual(registered.transport.args,['--stdio']);

  // list does not create a conversation or start a model turn.
  const child=spawn(binary,['app-server','--stdio','-c','analytics.enabled=false',
    '-c','check_for_update_on_startup=false'],{...opts,stdio:['pipe','pipe','ignore']});
  const closed=new Promise(resolve=>child.once('close',resolve));
  const pending=new Map();
  let seq=0;
  const input=createInterface({input:child.stdout,crlfDelay:Infinity});
  const fail=()=>{for(const task of pending.values())task.reject(new Error('Codex app server exited early'))};
  child.on('close',fail);
  child.on('error',fail);
  child.stdin.on('error',fail);
  input.on('line',line=>{
    let msg;
    try { msg=JSON.parse(line); }catch{return}
    if(msg.method||!pending.has(msg.id))return;
    const task=pending.get(msg.id);
    if(msg.error)task.reject(new Error('Codex '+task.method+' returned error '+msg.error.code));
    else task.resolve(msg.result);
  });
  const send=msg=>child.stdin.write(JSON.stringify(msg)+'\n');
  async function request(method,params){
    const id=++seq;
    let timer;
    try {
      return await new Promise((resolve,reject)=>{
        pending.set(id,{resolve,reject,method});
        timer=setTimeout(()=>reject(new Error('Codex '+method+' timeout')),30000);
        send({id,method,params});
      });
    } finally {clearTimeout(timer);pending.delete(id)}
  }
  try {
    await request('initialize',{clientInfo:{name:'dotmorn_mcp_check',version:'1.0.0'}});
    send({method:'initialized'});
    const status=await request('mcpServerStatus/list',{serverName:'dotmorn-one',detail:'toolsAndAuthOnly'});
    const server=status.data.find(r=>r.name==='dotmorn-one');
    assert.ok(server,'Client did not register the configured server');
    const actual=Object.values(server.tools).map(item=>item.name).sort();
    assert.deepEqual(actual,tools.map(item=>item.name).sort());
    assert.ok(actual.includes('notes_create')&&!actual.includes('notes_delete'));
    console.log('PASS Codex CLI',version,'loaded the generated configuration and discovered',actual.length,'authorized tools after desktop exit');
  } finally {
    child.stdin.end();
    const controller=new AbortController();
    await Promise.race([closed,delay(4000,null,{signal:controller.signal})]);
    controller.abort();
    if(child.exitCode===null){child.kill();await closed}
    input.close();
  }
}
