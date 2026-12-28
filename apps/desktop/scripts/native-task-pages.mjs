import {native} from './native-harness.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

await native(async({p,invoke,root})=>{
  for(let i=0;i<150&&(await invoke('library:jobs','',Number.MAX_SAFE_INTEGER))?.job?.state!=='已完成';i++)await delay(100);
  const pages=async cursor=>invoke('knowledge:tasks-page',root,cursor);
  let part=await pages(null);
  const original=part.next,keys=new Set();
  let pagesRead=0;
  for(;;){
    pagesRead++;
    assert.equal(part.total,2400);
    assert.ok(part.items.length>0&&part.items.length<=512);
    for(const item of part.items)keys.add(item.path+':'+item.offset);
    if(!part.next)break;
    part=await pages(part.next);
  }
  assert.equal(keys.size,2400);
  await assert.rejects(pages(original),/列表已刷新/);
  await p.getByRole('toolbar',{name:'工作台工具'}).getByRole('button',{name:/^任务清单/}).click();
  await p.getByRole('navigation',{name:'任务分类'}).getByRole('button',{name:'全部任务'}).click();
  const more=p.locator('.task-more');
  await more.waitFor();assert.match(await more.innerText(),/2400/);
  for(let i=0;i<3;i++)await more.click();
  await p.getByRole('button',{name:'看板',exact:true}).click();
  const cards=p.locator('.task-board .task-card');await cards.first().waitFor();
  await p.waitForFunction(()=>document.querySelector('.task-board strong')?.textContent?.includes('2400'));
  const count=await cards.count();
  assert.ok(count<230,'mounted '+count+' cards');
  await p.locator('.board-wrap').evaluate(el=>el.scrollTop=el.scrollHeight);
  await p.waitForFunction(()=>document.querySelector('.task-card-page:last-child article')!==null);
  assert.ok(await cards.count()<230);
  console.log('PASS: 2400 unique tasks, '+pagesRead+' IPC pages, '+count+' initially mounted cards, scroll to last');
},async({root,profile})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  for(let i=0;i<12;i++){
    await writeFile(path.join(root,'批次'+i+'.md'),Array.from({length:200},(_,j)=>'- [ ] 大任务列表 '+i+'-'+j).join('\n'));
  }
});
