import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {Vault} from './reference/main/vault.ts';
import {History} from './reference/main/history.ts';
import {KnowledgeIndex} from './reference/main/knowledge-index.ts';
import {extractTasks} from '../src/shared/markdown-knowledge.ts';
import {taskInboxPath,inboxMarker} from '../src/shared/contracts.ts';

async function setup(t:import('node:test').TestContext){
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'mynode-verify-'));
  t.after(()=>fs.rm(temp,{force:true,recursive:true}));
  await fs.mkdir(path.join(temp,'库'));
  const vault=await Vault.open(path.join(temp,'库'));
  const history=await new History(vault,path.join(temp,'profile')).init();
  return {vault,history,temp,root:vault.root};
}
test('标记和路径双重识别，普通同名笔记不得覆盖，组合检索与翻页',async t=>{
  const {vault,root}=await setup(t);
  await fs.mkdir(path.join(root,'DotMorn One 任务'));
  await fs.writeFile(path.join(root,taskInboxPath),'普通文章');
  assert.equal(await vault.hasInbox(),false);
  await assert.rejects(vault.createInboxTask(root,{text:'工作',dueDate:null,project:null,priority:null}));
  const index=new KnowledgeIndex(vault);
  for(let i=0;i<85;i++)index.record('开发/文档'+i+'.md',{text:'#后端 #检索\n数据库',revision:'rev'});
  index.record(taskInboxPath,{text:inboxMarker+'\n- [ ] 任务',revision:'rev'});
  assert.equal(index.query('数据','后端 检索','正文','开发',80).items.length,80);
  assert.equal(index.query('数据','后端 检索','正文','开发',160).items[84].line,2);
  assert.equal(index.query('数据','后端 未知','正文','开发',80).total,0);
  assert.equal(index.query('任务','','全部','',80).total,0);
  assert.equal(index.tasks().length,1);
  index.close();
});
test('父子移动、清理保护、批量修订冲突和重复续期',async t=>{
  const {vault,root}=await setup(t);
  const draft={text:'相同',dueDate:null,project:null,priority:null};
  await vault.createInboxTask(root,draft);
  await vault.createInboxTask(root,{...draft,text:'第二项'});
  async function items(){
    const note=(await vault.read(taskInboxPath))!;
    return extractTasks(note.text).map(item=>({...item,revision:note.revision,path:taskInboxPath,root}))
  }
  const parent=(await items())[0];
  await vault.createInboxTask(root,{...draft,parentTask:parent,text:'子项'});
  await vault.moveInboxTask({...((await items())[0]),direction:'down'});
  const moved=await items();
  assert.equal(moved[2].parent,moved[1].offset);
  assert.equal(moved[2].text,'子项');
  await vault.setTask({...moved[1],completed:true});
  assert.equal((await vault.clearInboxCompleted(root,(await items())[0].revision)).removed,0);
  const op={field:'completed',value:'yes'} as const;
  const anchors=await items();
  const preview=await vault.batchTasks(anchors,op);
  await vault.createInboxTask(root,{...draft,dueDate:'2027-02-28',repeat:'monthly'});
  await assert.rejects(vault.batchTasks(anchors,op,preview.token));
  assert.equal((await items())[0].completed,false);
  const records=await items();
  const plan=await vault.batchTasks(records,op);
  const result=await vault.batchTasks(records,op,plan.token);
  assert.deepEqual(result.done,[taskInboxPath]);assert.equal((await items()).length,5);
  assert.equal((await items()).filter(v=>!v.completed).length,1);
  await assert.rejects(vault.batchTasks(records,op,plan.token));
  await assert.rejects(vault.guardInbox('DotMorn One 任务'));
});
test('多文件预检、保留引用前缀、同名任务精确定位',async t=>{
  const {vault,root}=await setup(t);
  const a=await vault.create('A','> - [ ] 任务\r\n\r\n- [ ] 任务\r\n');
  const b=await vault.create('B','- [ ] 任务\n');
  const items=[a,b].map(({path,note})=>({path,revision:note.revision,offset:extractTasks(note.text)[0].offset}));
  const op={field:'project',value:'测试'} as const;
  const preview=await vault.batchTasks(items,op);
  await fs.appendFile(path.join(root,b.path),'变化');
  await assert.rejects(vault.batchTasks(items,op,preview.token));
  assert.equal((await vault.read(a.path))!.text,a.note.text);
  const next=await vault.batchTasks(items.slice(0,1),op);
  await vault.batchTasks(items.slice(0,1),op,next.token);
  assert.equal((await vault.read(a.path))!.text,'> - [ ] 任务 #项目/测试\r\n\r\n- [ ] 任务\r\n');
});
test('备份仅在库外，重复启动、BOM、换行、画布扩展字段、附件及过期恢复',async t=>{
  const {vault,history,root,temp}=await setup(t);
  const a=await vault.create('历史','\ufeff旧文\r\n第二行\n');
  const canvas=await vault.createCanvas('图','{"nodes":[],"edges":[],"extra":42}');
  await vault.createBase('视图');
  await fs.mkdir(path.join(root,'.git'));
  const bytes=Buffer.from([0,255,1,42]);
  await fs.writeFile(path.join(root,'图.png'),bytes);
  await assert.rejects(history.choose(root));
  const dir=path.join(temp,'backup');await fs.mkdir(dir);await history.choose(dir);
  await history.action({kind:'preferences',auto:true,days:1});await history.automatic();
  const info=await history.info();assert.equal(info.list.length,1);
  const snap=info.list[0];assert.equal(snap.files.length,4);assert.ok(snap.excluded.includes('.git'));
  await vault.save(a.path,'新版',a.note.revision);
  await fs.writeFile(path.join(root,'图.png'),'lost');
  const input={id:snap.id,paths:snap.files.map(t=>t.path)};
  const diff=await history.action({...input,kind:'compare'});
  const check=Object.fromEntries(diff.comparison!.map(c=>[c.path,c.revision]));
  const copy=await history.action({...input,kind:'copy',check});
  assert.equal(copy.restored!.length,4);
  assert.equal((await vault.read(a.path))!.text,'新版');
  await fs.writeFile(path.join(root,'新增.md'),'保留');
  await history.action({...input,kind:'restore',check});
  assert.equal((await vault.read(a.path))!.text,a.note.text);
  assert.equal((await vault.read(canvas.path))!.text,canvas.note.text);
  assert.deepEqual(await fs.readFile(path.join(root,'图.png')),bytes);
  assert.equal((await vault.read('新增.md'))!.text,'保留');
  await assert.rejects(history.action({...input,kind:'restore',check}));
  const dir2=path.join(dir,'MyNode-'+history.key);
  await fs.writeFile(path.join(dir2,snap.files[0].hash+'.blob'),'损坏');
  await assert.rejects(history.action({...input,kind:'compare'}));
});

test('批量中途冲突保留恢复点，未执行项原样保留，历史保存失败不写盘',async t=>{
  const {vault,history,root}=await setup(t);
  const files=await Promise.all(['一','二','三'].map(v=>vault.create(v,'- [ ] 待办\n')));
  const items=files.map(({path,note})=>({path,revision:note.revision,offset:3}));
  const op={field:'completed',value:'yes'} as const;
  const plan=await vault.batchTasks(items,op);
  const original=vault.snapshot!;
  vault.snapshot=async(reason,paths)=>{
    await original(reason,paths);
    if(paths.length===3)await fs.writeFile(path.join(root,'二.md'),'外部编辑');
  };
  const result=await vault.batchTasks(items,op,plan.token);
  assert.deepEqual(result.done,['一.md']);assert.match(result.failed,/二.md/);assert.deepEqual(result.remaining,['三.md']);
  assert.equal((await vault.read('二.md'))?.text,'外部编辑');assert.equal((await vault.read('三.md'))?.text,files[2].note.text);
  const snapshot=(await history.info()).list.find(i=>i.reason==='批量任务')!;
  const check={'一.md':(await vault.read('一.md'))!.revision};
  await history.action({kind:'restore',id:snapshot.id,paths:['一.md'],check});
  assert.equal((await vault.read('一.md'))?.text,files[0].note.text);
  vault.snapshot=async()=>{throw Error('测试盘空间不足')};
  await assert.rejects(vault.save('三.md','不应写入',files[2].note.revision),/空间不足/);
  assert.equal((await vault.read('三.md'))?.text,files[2].note.text);
});
test('无效备份目标和目录联接不会混入备份',async t=>{
  const {vault,history,root,temp}=await setup(t);
  await vault.create('备份','记录');
  const target=path.join(temp,'backup');await fs.mkdir(target);
  await fs.symlink(target,path.join(root,'映射'),'junction');
  await history.choose(target);await history.backup();
  const first=await history.info();assert.equal(first.list.length,1);assert.ok(first.list[0].excluded.includes('映射'));
  await fs.rename(target,path.join(temp,'暂时离线'));
  await assert.rejects(history.backup());assert.ok(history.prefs.failure);
  await fs.rename(path.join(temp,'暂时离线'),target);assert.equal((await history.info()).list.length,1);
});

test('批改只匹配独立标记，清理保留格式特殊的已完成子项与父行', async t => {
  const {vault,root}=await setup(t);
  const raw='> - [ ] 比较A🔼B与路径x#项目/示例   🔽  \r\n';
  const {path,note}=await vault.create('原样保留',raw);
  const anchor={path,revision:note.revision,offset:extractTasks(raw)[0].offset};
  const op={field:'priority',value:'high'} as const;
  const plan=await vault.batchTasks([anchor],op);
  await vault.batchTasks([anchor],op,plan.token);
  assert.equal((await vault.read(path))?.text,raw.replace('🔽','⏫'));
  const content=inboxMarker+'\n- [x] 父行\n  * [x] 格式不同的子项\n';
  await fs.mkdir(root+'/DotMorn One 任务',{recursive:true});
  const saved=await vault.createMarkdown(taskInboxPath, content);
  const tasks=extractTasks(content);
  assert.equal(tasks[1].parent,tasks[0].offset);
  assert.equal((await vault.clearInboxCompleted(root,saved.note.revision)).removed,0);
  await assert.rejects(vault.deleteInboxTask({root,path:taskInboxPath,revision:saved.note.revision,offset:tasks[0].offset}));
  assert.equal((await vault.read(taskInboxPath))?.text,content);
});
