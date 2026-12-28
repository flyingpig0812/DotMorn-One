import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GitService } from './reference/main/git-service.ts';
import { Vault } from './reference/main/vault.ts';

import {working,validateMerged,writeVersion} from './reference/main/conflict-files.ts';
const run = promisify(execFile);

async function git(root: string, ...args: string[]) {
  return (await run('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true })).stdout;
}

async function identity(root: string) {
  await git(root, 'config', 'user.name', 'MyNode Test');
  await git(root, 'config', 'user.email', 'mynode@example.invalid');
  await git(root, 'config', 'core.autocrlf', 'false');
  await git(root, 'config', 'commit.gpgSign', 'false');
}

test('两份克隆双向同步，数据库、白板和图片冲突安全落盘',async t=>{
  const temp=await mkdtemp(path.join(tmpdir(),'MyNode-git-format-'));
  t.after(()=>rm(temp,{recursive:true,force:true,maxRetries:4}));
  const root=await (await import('node:fs/promises')).realpath(temp);
  const remote=path.join(root,'服务.git');
  await git(root,'init','--bare','--initial-branch=main',remote);
  const a=path.join(root,'A'),b=path.join(root,'B');
  await mkdir(a);await mkdir(b);
  const one=new GitService(a),two=new GitService(b);
  await one.clone(remote);await identity(a);
  await assert.rejects(one.clone(remote));
  const base='配置.base',canvas='面板.canvas',image='附件.png';
  async function add(dir:string,id:number){
    await writeFile(path.join(dir,base),'# 保留说明\nviews:\n  - type: table\n    name: 视图'+id+'\n');
    await writeFile(path.join(dir,canvas),JSON.stringify({nodes:[],edges:[],custom:id}));
    await writeFile(path.join(dir,image),Buffer.from([0,255,3,id]));
    await git(dir,'add','--',base,canvas,image);await git(dir,'commit','-m','version '+id);
  }
  // B 在写入本地配置前已经签出。将样例换行固定在仓库内，隔离系统 autocrlf 设置。
  await writeFile(path.join(a,'.gitattributes'),'* text eol=lf\n*.png -text\n');
  await git(a,'add','--','.gitattributes');
  await add(a,1);await one.act('push');
  await two.clone(remote);await identity(b);
  assert.deepEqual((await two.state()).changes,[]);
  assert.equal((await two.act('sync')).syncMessage,'无需同步。');
  await add(b,2);await two.act('push');await one.act('sync');
  assert.deepEqual(await readFile(path.join(a,image)),Buffer.from([0,255,3,2]));
  await add(a,3);await add(b,4);await one.act('push');await assert.rejects(two.act('sync'));
  const groups=(await two.state()).conflictGroups;
  assert.equal(groups.length,3);assert.ok(groups.every(g=>g.resolvable));
  assert.throws(()=>validateMerged(base,'views: ['));
  assert.throws(()=>validateMerged(canvas,'{"nodes":[{}]}'));
  const vault=await Vault.open(b);
  for(const file of [base,canvas,image]){
    const c=await two.conflict(file);
    const current=await working(vault,file);
    assert.notEqual(c.ours,c.theirs);
    if(file===image){
      assert.equal(c.binary,true);
      await writeVersion(vault,'本机.png',c.ours!,null);
      await assert.rejects(writeVersion(vault,'本机.png',c.ours!,null));
      assert.deepEqual(await readFile(path.join(b,'本机.png')),Buffer.from([0,255,3,4]));
    }
    const next=await writeVersion(vault,file,c.theirs!,current);
    const rev=async(file:string)=>(await working(vault,file))?.revision??null;
    await two.resolveConflict(file,c.fingerprint,file,{[file]:next.revision},rev);
    assert.deepEqual(await readFile(path.join(b,file)),await readFile(path.join(a,file)));
  }
  assert.equal((await two.state()).conflicts.length,0);
  assert.equal((await two.state()).changes.find(c=>c.path==='本机.png')?.staged,'.');
  await two.act('commit','采用传入版本');await two.act('stage','本机.png');await two.act('commit','保留本机副本');
  await two.act('sync');await one.act('sync');
  assert.deepEqual(await readFile(path.join(a,'本机.png')),Buffer.from([0,255,3,4]));
});
