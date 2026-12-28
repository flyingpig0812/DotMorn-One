import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Vault} from './reference/main/vault.ts';
import {createLibrary} from './reference/main/welcome.ts';
import {History} from './reference/main/history.ts';
import {inboxMarker,legacyInboxPath,taskInboxPath} from '../src/shared/contracts.ts';
import {loadSession,saveSession} from './reference/main/workspace-session.ts';

async function setup(t:TestContext){
  const temp=await fs.mkdtemp(path.join(tmpdir(),'DotMorn-One-upgrade-'));
  t.after(()=>fs.rm(temp,{force:true,recursive:true,maxRetries:4}));
  const root=await createLibrary(temp,'测试库');
  const profile=path.join(temp,'profile');
  const vault=await Vault.open(root);
  async function write(file:string,contents:string){
    await fs.mkdir(path.join(root,path.dirname(file)),{recursive:true});
    await fs.writeFile(path.join(root,file),contents);
  }
  return {temp,vault,root,profile,write};
}
const draft={text:'追加一条',priority:null,project:null,dueDate:null};
test('旧库复用原收件箱，布局筛选升级，重名普通笔记保留',async t=>{
  const {profile,root,vault,write}=await setup(t);
  await write(legacyInboxPath,inboxMarker+'\n- [ ] 原任务\n');
  await saveSession(profile,root,{taskView:{source:legacyInboxPath,filter:'全部'}});
  assert.equal((await loadSession(profile,root,await vault.list()))?.taskView.source,'inbox');
  assert.ok((await vault.createInboxTask(root,draft)).ok);
  assert.equal(await vault.read(taskInboxPath),null);
  await write(taskInboxPath,'我自己的文档');
  await vault.importInboxTasks(root,[{...draft,completed:false}]);
  assert.equal((await vault.read(taskInboxPath))?.text,'我自己的文档');
  assert.equal((await vault.read(legacyInboxPath))?.text.match(/追加一条/g)?.length,2);
  await vault.guardInbox(taskInboxPath);
  await assert.rejects(vault.guardInbox(legacyInboxPath),/任务收件箱/);
});
test('两个有效收件箱需明确选择，现有任务写回来源，普通同名旧文件不接管',async t=>{
  const {root,vault,write}=await setup(t);
  await write(legacyInboxPath,'我自己的任务');
  assert.ok((await vault.createInboxTask(root,draft)).ok);
  assert.equal((await vault.read(legacyInboxPath))?.text,'我自己的任务');
  const fresh=await vault.read(taskInboxPath);
  await write(legacyInboxPath,inboxMarker+'\n- [x] 旧的\n');
  await assert.rejects(vault.createInboxTask(root,draft),/选择写入/);
  vault.chooseInbox=async files=>files.find(f=>f===legacyInboxPath)!;
  await vault.createInboxTask(root,draft);
  assert.equal((await vault.clearInboxCompleted(root,(await vault.read(legacyInboxPath))!.revision,legacyInboxPath)).removed,1);
  assert.deepEqual(await vault.read(taskInboxPath),fresh);
  assert.match((await vault.read(legacyInboxPath))!.text,/追加一条/);
});
test('示例库只能新建，拒绝目录穿越、合并已有文件夹',async t=>{
  const {temp}=await setup(t);
  await assert.rejects(createLibrary(temp,'../目录',true));
  await assert.rejects(createLibrary(temp,'测试库',true),/同名/);
  const example=await createLibrary(temp,'示例',true);
  assert.deepEqual((await fs.readdir(example)).sort(),['欢迎使用 DotMorn One.md','接口排查.md'].sort());
});
test('保留期限先预览，保留最后一份完整备份，重启后仍不会自动清理',async t=>{
  const {temp,vault,profile}=await setup(t);
  const history=await new History(vault,profile).init();
  const now=Date.now();t.mock.timers.enable({apis:['Date'],now});
  const {path:file}=await vault.create('测试','数据');
  await history.capture('保存',[file]);await history.choose(temp);await history.backup();
  t.mock.timers.tick(10*86400000);
  const before=await history.info();assert.equal(before.retention,30);
  const preview=(await history.action({kind:'preview-retention',days:7})).info;
  assert.equal(preview.expired.length,1);assert.ok(preview.expired[0].startsWith('h'));assert.ok(preview.reclaim>0);
  assert.equal((await history.info()).expired.length,0);
  await history.action({kind:'retention',days:7});
  const again=await new History(vault,profile).init();
  assert.equal((await again.info()).retention,7);assert.equal((await again.info()).list.length,2);
  assert.equal((await again.action({kind:'retention',days:0})).info.expired.length,0);
  await assert.rejects(again.action({kind:'retention',days:-1}));
});

test('DotTask 任务继续写入原收件箱，不创建第二份',async t=>{
  const {root,vault,write}=await setup(t);
  const original='DotTask 任务/收件箱.md';
  await write(original,inboxMarker+'\n- [ ] 原任务\n');
  assert.ok((await vault.createInboxTask(root,draft)).ok);
  assert.match((await vault.read(original))!.text,/原任务[\s\S]*追加一条/);
  assert.ok(!(await vault.list()).some(n=>n.path===taskInboxPath));
});
