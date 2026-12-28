// Opt-in Windows acceptance probe for large libraries. Run from the refactor/tauri workspace with `node apps/desktop/scripts/native-large.mjs <exe> 100000`.
// The harness uses a new random profile, a disposable vault and CDP over loopback.
import { native } from './native-harness.mjs';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const count = Number(process.argv[3] ?? 100000);
assert.ok(Number.isInteger(count) && count >= 10000 && count <= 100000);
const file = '000-交互.md';
const initial = '# 交互\n\n持续编辑';
const stamp = () => Math.round(performance.now());
let ready;
const stats = { count, bytesPerSample: 2048 };
async function until(fn, max=30000, delay=100) {
  const start = stamp();
  while (stamp() - start < max) {
    const value = await fn();
    if (value) return value;
    await wait(delay);
  }
  throw Error('Probe timeout at ' + fn.toString().slice(0,130));
}
await native(async ({ p, root, invoke }) => {
  p.setDefaultTimeout(60000);
  const job = async () => (await invoke('library:jobs','',Number.MAX_SAFE_INTEGER)).job;
  stats.visibleMs = stamp() - ready;
  await p.evaluate(expected=>{
    const state = window.qaPerf = { gaps:[], long:[], events:0, hidden:0, mounted:0 };
    let last = performance.now();
    state.timer = setInterval(()=>{
      const now=performance.now();
      state.mounted=Math.max(state.mounted,document.querySelectorAll('.file-window .file-row').length);
      if(document.hidden)state.hidden++;
      else state.gaps.push(Math.round(now-last));
      last=now;
    },50);
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      state.watch = new PerformanceObserver(list=>{
        for(const e of list.getEntries()) state.long.push(Math.round(e.duration));
      });
      state.watch.observe({entryTypes:['longtask']});
    }
    window.addEventListener('library-progress',({detail:j})=>{
      state.events++;
      // A save during the first pass immediately queues an incremental pass.
      // Remember the terminal event even when that next pass is already running.
      if(j?.total===expected && ['已完成','部分完成','失败'].includes(j.state))
        state.full ??= {state:j.state,failures:j.failures,storage:j.storage,done:j.done};
    });
  },count);
  await p.locator('.job-trigger').waitFor();
  stats.statusMs = stamp()-ready;
  const row=p.locator('[data-item="000-交互.md"]').first();
  await row.waitFor({timeout:120000});
  stats.fileVisibleMs=stamp()-ready;
  const observed = await job();
  console.log('File visible', stats,observed.phase,observed.state,observed.done);
  assert.equal(observed.state,'进行中','The editor must be available before indexing completes');
  await p.locator('.job-trigger').click();
  const actions=p.getByRole('region',{name:'后台任务'});
  const a=stamp();
  await actions.getByRole('button',{name:'暂停',exact:true}).click();
  await actions.getByRole('button',{name:'继续',exact:true}).waitFor();
  stats.pauseMs=stamp()-a;
  const stopped = await job();
  assert.equal(stopped.state,'已暂停');
  await wait(500);
  assert.equal((await job()).state,'已暂停');
  const b=stamp();
  await actions.getByRole('button',{name:'继续',exact:true}).click();
  await actions.getByRole('button',{name:'暂停',exact:true}).waitFor();
  stats.resumeMs=stamp()-b;
  await actions.getByLabel('收起后台任务').click();
  const c=stamp();
  await row.click();
  const ed=p.locator('.primary-group .cm-content').first();
  await ed.waitFor();
  stats.openEditorMs=stamp()-c;
  const before=await job();
  assert.equal(before.state,'进行中');
  assert.ok((await ed.innerText()).includes('持续编辑'));
  await ed.click();
  await p.keyboard.press('Control+End');
  const typed=' 后台保存成功 👋';
  const d=stamp();
  await p.keyboard.insertText(typed);
  await p.keyboard.press('Control+s');
  await until(async()=>await readFile(path.join(root,file),'utf8')===initial+typed,25000,20);
  stats.typeAndSaveMs=stamp()-d;
  stats.savedAtMs=stamp()-ready;
  const after=await job();
  stats.duringSave = [before.phase,before.done,after.phase,after.done];
  assert.equal(after.state,'进行中');
  console.log('Concurrent edit',stats);
  let next=0;
  const end=await until(async()=>{
    const j=await job();
    const full=await p.evaluate(()=>window.qaPerf.full);
    assert.notEqual(j.state,'失败');
    if(full){ assert.equal(full.state,'已完成');return full; }
    if(stamp()>next){next=stamp()+15000;console.log(j.phase,j.done,j.total,j.state)}
    return j.state==='已完成' && j.total===count && j;
  },1500000,500);
  assert.equal(end.done,count);
  assert.equal(end.failures,0);
  assert.equal(end.storage,'SQLite FTS5');
  stats.doneMs=stamp()-ready;
  await until(async()=>{ const j=await job();assert.notEqual(j.state,'失败');return j.state==='已完成'; },150000,300);
  stats.settledMs=stamp()-ready;
  const counts=[[ '技术样本',count-1 ],['唯一编号000314',1],['后台保存成功',1]];
  stats.queries=[];
  for(const [q,n] of counts){
    const t=stamp();
    const hit=await invoke('work:query',q,'','正文','',40,'',{timing:true});
    const ms=stamp()-t;
    stats.queries.push([q,ms,hit.total]);
    assert.equal(hit.total,n,q);
    assert.equal(hit.items.length,Math.min(40,n));
    assert.equal(hit.timing.backend,'fts');
    (stats.queryTiming??=[]).push({...hit.timing,elapsedMs:ms});
    if(n===count-1){
      assert.deepEqual(hit.items.map(v=>v.path),Array.from({length:40},(_,i)=>
        '技术000/'+String(i).padStart(6,'0')+'.md'));
      assert.ok(hit.items.every(v=>v.line===1 && v.snippet.includes('技术样本')));
    }
  }
  // Keep the first cold result above. Vary only page size to separate the
  // cost of finding matches from reading the snippets shown in the dialog.
  stats.repeatQueries=[];
  for(const limit of [1,40,40,1,1,40]){
    const t=stamp();
    const hit=await invoke('work:query',counts[0][0],'','正文','',limit);
    stats.repeatQueries.push({limit,ms:stamp()-t});
    assert.equal(hit.total,counts[0][1]);
    assert.equal(hit.items.length,limit);
  }
  await p.keyboard.press('Control+p');
  const dialog=p.getByRole('dialog',{name:'搜索笔记'});
  const field=dialog.getByLabel('搜索词');
  await field.fill('唯一编号000314');
  await dialog.getByText('000314',{exact:true}).first().waitFor();
  await field.press('Enter');
  await p.locator('.cm-activeLine').filter({hasText:'唯一编号000314'}).first().waitFor();
  stats.navigation=true;
  const last='技术'+String(Math.floor((count-2)/500)).padStart(3,'0')+'/'+String(count-2).padStart(6,'0')+'.md';
  await p.evaluate(path=>window.dispatchEvent(new CustomEvent('reveal-note',{detail:path})),last);
  await p.waitForFunction(target=>{
    const el=document.activeElement;
    if(el?.dataset.item!==target)return false;
    const a=el.getBoundingClientRect(),b=el.closest('.file-scroll').getBoundingClientRect();
    return a.top>=b.top-1 && a.bottom<=b.bottom+1;
  },last);
  const lastRow=p.locator('.file-row:focus');
  const item=lastRow.locator('xpath=ancestor::li[@aria-posinset][1]');
  stats.finalRow={
    position:Number(await item.getAttribute('aria-posinset')),
    total:Number(await item.getAttribute('aria-setsize')),
    scrollTop:await p.locator('.file-scroll').first().evaluate(e=>Math.round(e.scrollTop))
  };
  assert.equal(stats.finalRow.total,count+Math.ceil((count-1)/500));
  assert.equal(stats.finalRow.position,stats.finalRow.total-1);
  assert.ok(stats.finalRow.scrollTop>count*25);
  assert.equal(await readFile(path.join(root,file),'utf8'),initial+typed);
  stats.responsiveness=await p.evaluate(()=>{
    const {timer,gaps,long,events,hidden,watch,mounted}=window.qaPerf;
    clearInterval(timer);watch?.disconnect();
    gaps.sort((a,b)=>a-b);
    return {events,mounted,intervalMs:50,visibleSamples:gaps.length,hiddenSamples:hidden,p95:gaps[Math.floor(gaps.length*.95)],
            p99:gaps[Math.floor(gaps.length*.99)],max:gaps.at(-1),longestJsMs:Math.max(0,...long),
            over250ms:gaps.filter(x=>x>250).length,over1000ms:gaps.filter(x=>x>1000).length};
  });
  assert.ok(stats.responsiveness.mounted>0 && stats.responsiveness.mounted<180);
  console.log('MEASURED '+JSON.stringify(stats));
  assert.ok(stats.responsiveness.events>1);
},async({profile,root})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,file),initial);
  for(let i=0;i<count-1;i+=500){
    const dir=path.join(root,'技术'+String(i/500).padStart(3,'0'));
    await mkdir(dir);
    for(let k=0;k<500;k+=50){
      await Promise.all(Array.from({length:Math.min(50,count-1-i-k)},(_,j)=>{
        const id=String(i+k+j).padStart(6,'0');
        const header='# 技术样本\n\n唯一编号'+id+' #工程\n- [ ] 记录 '+id+'\n';
        return writeFile(path.join(dir,id+'.md'),header+'x'.repeat(2048-Buffer.byteLength(header)));
      }));
    }
    if((i+500)%25000===0)console.log('Fixture ready',i+500);
  }
  ready=stamp();
});
console.log('PASS Windows release, live UI, background pause/resume, concurrent save, index, query and navigation');
