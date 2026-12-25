import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { _electron as electron } from 'playwright';
import { chooseTheme } from './choose-theme.mjs';

const temp = await mkdtemp(path.join(tmpdir(), 'DotMorn-One-search-'));
const vault = path.join(temp, '示例笔记库');
const output = process.argv[2];
await mkdir(path.join(vault, '工作', 'OMS'), {recursive:true});
await mkdir(path.join(vault, '工作', '周计划'));
await mkdir(path.join(vault, '工作', '会议'));
for (const [dir,name,body] of [
  ['会议','会议记录','联调测试 #工作'],
  ['OMS','销售报表核对','检查 SalesReport 接口 #工作 #数据'],
  ['周计划','本周工作计划','核对销售进度 #工作']
]) await writeFile(path.join(vault,'工作',dir,name+'.md'), '# '+name+'\n\n'+body+'\n');
for (const ext of ['canvas','base','pdf']) await writeFile(path.join(vault,'专题.'+ext),'');
const app = await electron.launch({args:['.', '--user-data-dir='+path.join(temp,'profile')]});
try {
  const p = await app.firstWindow();
  p.setDefaultTimeout(7000);
  const errors = [];
  p.on('pageerror',e=>errors.push(e.message));
  await app.evaluate(({dialog},root)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[root]});},vault);
  const button = (name,root=p)=>root.getByRole('button',{name, exact:typeof name==='string'});
  const dialog = p.getByRole('dialog',{name:'搜索笔记'});
  const q = dialog.getByLabel('搜索词');
  const click = name=>button(name,dialog).click();
  const more = ()=>click('更多搜索操作');
  const filter = ()=>click(/^筛选/);
  const shot = async name=>{if(output) await dialog.screenshot({path:path.join(output,name+'.png')});};
  const esc = ()=>p.keyboard.press('Escape');
  const search = async term=>{
    await q.fill(term);
    await dialog.locator('.search-status').filter({hasText:'共 '}).waitFor();
    await dialog.locator('.search-results[aria-busy=false]').waitFor();
  };
  await button('选择文件夹').click();
  await chooseTheme(p,'浅紫');
  await p.keyboard.press('Control+p');
  await dialog.getByText(/暂无最近打开/).waitFor();
  await esc();
  for(const title of ['会议记录','销售报表核对','本周工作计划']){
    await p.keyboard.press('Control+p');
    await search(title);
    await q.press('Enter');
    await dialog.waitFor({state:'hidden'});
    await p.locator('.cm-content').filter({hasText:title}).first().waitFor();
  }
  await p.keyboard.press('Control+o');
  await dialog.getByText('最近打开').waitFor();
  assert.ok(await q.evaluate(e=>e===document.activeElement));
  assert.deepEqual(await dialog.locator('strong').allTextContents(),['本周工作计划','销售报表核对','会议记录']);
  await shot('recent');
  await q.press('ArrowUp');
  assert.equal(await dialog.locator('.current strong').innerText(),'会议记录');
  await q.press('ArrowDown');
  assert.equal(await dialog.locator('.current strong').innerText(),'本周工作计划');
  await filter();
  await dialog.getByLabel('搜索范围').selectOption('正文');
  await dialog.getByLabel('限定目录').fill('工作');
  await dialog.getByLabel('必选标签').fill('工作 数据');
  await search('salesreport');
  await dialog.locator('.search-snippet').getByText('SalesReport').waitFor();
  await shot('filters');
  await filter();
  await button('筛选 3',dialog).waitFor();
  await more();
  await click('保存当前搜索');
  await dialog.getByLabel('搜索名称').fill('报表查询');
  await click('保存搜索');
  await button('报表查询 · 笔记',dialog).waitFor();
  await esc();
  await q.press('Enter');
  await dialog.waitFor({state:'hidden'});
  await p.keyboard.press('Control+p');
  await more();
  await shot('menu');
  const record = dialog.getByRole('checkbox',{name:'保留本库搜索历史'});
  assert.ok(await record.evaluate(input => {
    const label = input.closest('label');
    const range = document.createRange();
    range.selectNodeContents(label.lastChild);
    const text = range.getBoundingClientRect(), box = input.getBoundingClientRect();
    return box.width === 16 && box.height === 16 && Math.abs(text.left - box.right - 6) <= 1 &&
      Math.abs(box.top + box.height / 2 - text.top - text.height / 2) <= 1;
  }), '历史复选框和文字对齐');
  await record.uncheck();
  await record.check();
  await click('清空搜索历史');
  await click('取消');
  await more();
  await click('搜索历史');
  await button('salesreport · 笔记',dialog).waitFor();
  await esc();
  await more();
  await click('清空搜索历史');
  await click('确认清空');
  await more();
  assert.ok(await button('清空搜索历史',dialog).isDisabled());
  await click('已保存的搜索');
  await click('报表查询 · 笔记');
  assert.equal(await q.inputValue(),'salesreport');
  await filter();
  await click('重置筛选');
  assert.equal(await q.inputValue(),'salesreport');
  await dialog.getByLabel('搜索范围').selectOption('路径');
  await search('OMS');
  await dialog.getByText('销售报表核对',{exact:true}).waitFor();
  await click('重置筛选');
  await q.fill('专题');
  for (const [kind,ext] of [['白板','canvas'],['数据库','base'],['附件','pdf']]){
    await dialog.getByLabel('文件类型').selectOption(kind);
    await dialog.locator('strong').filter({hasText:'专题.'+ext}).waitFor();
  }
  await click('重置筛选');
  await dialog.getByText('没有找到符合条件的笔记。').waitFor();
  await more();
  await esc();
  await dialog.getByLabel('搜索范围').waitFor();
  await esc();
  await q.waitFor();
  await esc();
  await dialog.waitFor({state:'hidden'});
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows().find(w=>w.isVisible()); w.unmaximize(); w.setSize(820,540);});
  for(const [theme,name] of [['深色','dark'],['浅色','light']]){
    await chooseTheme(p,theme);
    await p.keyboard.press('Control+p');
    await search('销售');
    await filter();
    await shot(name);
    assert.ok(await dialog.evaluate(d=>d.clientWidth===d.scrollWidth && d.offsetHeight<=innerHeight*.75+1));
    await more();
    assert.ok(await dialog.locator('.query-popover').evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight));
    await click('搜索历史');
    await esc();
    await esc();
    await esc();
    await dialog.waitFor({state:'hidden'});
  }
  assert.deepEqual(errors,[]);
  console.log('搜索笔记交互、最近记录、筛选、快捷键、历史、保存、三种主题与小窗口验证通过');
} finally {await app.close();}
