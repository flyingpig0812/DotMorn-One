import {fixture,until} from './save-fixture.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const f=await fixture();
try{
 const text=await readFile(new URL('../../../docs/examples/markdown-showcase.md',import.meta.url),'utf8');
 await writeFile(f.file('查询优化'),text+'\n![[读书笔记]]\n');
 const page=await f.launch();
 page.on('pageerror',e=>console.log(e.message));
 const errors=[];page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,100))});
 await f.note('查询优化').click();
 await f.button('阅读').click();
 const host=page.locator('.primary-group .preview');
 await host.locator('h1').first().waitFor();
 assert.ok(!(await host.innerText()).includes('内部批注'));
 for(const selector of ['.dt-toc','mark strong','strong em,em strong','u','sup','kbd','.dt-callout','details.DETAILS','table mark','.katex','.dt-diagram img','.dt-embed h1']){
   await host.locator(selector).first().waitFor();
 }
 await host.locator('.dt-toc').getByText('计划',{exact:true}).last().click();
 assert.equal(await host.locator('h2[id="计划-1"]').count(),1);
 await f.button('即时预览').click();
 await page.locator('.cm-content .dt-toc').first().waitFor();
 await page.locator('.cm-content .dt-diagram img').first().waitFor();
 await page.locator('.cm-content table strong').first().waitFor();
 console.log('阅读、目录、即时预览通过');
 await page.getByRole('button',{name:/^任务清单/}).first().click();
 await f.button('笔记待办').click();
 const tasks=page.getByRole('region',{name:'任务清单',exact:true});
 await tasks.getByText('交付演示',{exact:true}).first().waitFor();
 const begin=Date.now();
 await writeFile(f.file('发布流程'),'# 外部写入\n\n- [ ] 增量任务\n');
 await tasks.getByText('增量任务',{exact:true}).first().waitFor();
 console.log('外部任务可见耗时 ms',Date.now()-begin);
 const box=tasks.getByRole('checkbox',{name:/^增量任务/});
 const latency=await box.evaluate(input=>{
   const begin=performance.now();input.click();
   return new Promise(resolve=>requestAnimationFrame(()=>resolve({elapsed:performance.now()-begin,completed:input.closest('.task-row')?.classList.contains('completed')||!input.isConnected})));
 });
 assert.equal(latency.completed,true);
 await until(async()=>/\[x\] 增量任务/i.test(await f.read('发布流程')),'写回勾选');
 console.log('勾选首帧 ms',latency.elapsed);
 await f.button('收件箱').first().click();
 await f.button('新建任务').first().click();
 const input=page.getByPlaceholder('输入任务内容，按 Enter 保存');
 await input.fill('独立任务回归');
 const started=Date.now();await input.press('Enter');
 await tasks.getByText('独立任务回归',{exact:true}).first().waitFor();
 console.log('新建任务可见 ms',Date.now()-started);
 assert.deepEqual(errors,[]);
}finally{await f.finish()}
