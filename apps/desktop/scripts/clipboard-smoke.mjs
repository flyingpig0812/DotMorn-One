import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {fixture,until} from './save-fixture.mjs';

const f=await fixture();
try{
  const source='今天 **库存调整** 与 [出库流程](https://example.org) 完成';
  const doc=[source,'','实体 &amp; &lt; &gt; &quot; &copy; &#20013; &hellip; &nbsp;','`&lt;`','结尾'].join('\n');
  await writeFile(f.file('查询优化'),doc);
  const page=await f.launch();
  await f.note('查询优化').click();
  const editor=page.locator('.primary-group .cm-content').first();
  const lines=editor.locator(':scope > .cm-line');
  await editor.getByText('今天',{exact:false}).waitFor();
  const key=k=>page.keyboard.press(k);
  // 使用临时 DataTransfer，不读写用户的系统剪贴板。
  function event(type,values={}){
    return editor.evaluate((el,{type,values})=>{
      const d=new DataTransfer();
      for(const [k,v] of Object.entries(values))d.setData(k,v);
      const e=new ClipboardEvent(type,{clipboardData:d,bubbles:true,cancelable:true});
      el.dispatchEvent(e);
      if(!e.defaultPrevented)throw Error(type+' 未处理');
      return Object.fromEntries(d.types.map(t=>[t,d.getData(t)]));
    },{type,values});
  }
  async function select(word){
    await lines.first().click();
    await key('Home');
    for(let i=0;i<source.indexOf(word);i++)await key('ArrowRight');
    for(let i=0;i<word.length;i++)await key('Shift+ArrowRight');
  }
  async function paste(values,expected){
    await key('Control+End');
    await event('paste',values);
    assert.ok((await editor.innerText()).endsWith('结尾'+expected),await editor.innerText());
    await key('Control+z');
    assert.equal(await lines.last().innerText(),'结尾');
  }
  assert.equal((await lines.nth(2).innerText()).trim(),'实体 & < > " © 中 …');
  assert.equal(await lines.nth(3).innerText(),'&lt;');
  await select('库存');
  assert.deepEqual(await event('copy'),{'text/plain':'库存'});
  await key('Home');await key('Shift+End');
  assert.equal((await event('copy'))['text/plain'],'今天 库存调整 与 出库流程 完成');
  const html={'text/plain':'库存与链接','text/html':'<b>库存</b>与<a href="https://example.org">链接</a>'};
  await paste(html,'库存与链接');
  await f.button('源码').click();
  await select('库存');
  const formatted=await event('copy');
  assert.equal(formatted['text/plain'],'**库存**');
  await paste(formatted,'**库存**');
  await select('出库流程');
  assert.equal((await event('copy'))['text/plain'],'[出库流程](https://example.org)');
  await select('库存');
  assert.equal((await event('cut'))['text/plain'],'**库存**');
  assert.equal(await lines.first().innerText(),source.replace('库存',''));
  await key('Control+z');
  assert.equal(await lines.first().innerText(),source);
  await paste(html,'**库存**与[链接](https://example.org)');
  await paste({'text/html':'<table><tr><th>项目</th><th>数量</th></tr><tr><td>A</td><td>1</td></tr></table>'},'| 项目 | 数量 |\n| --- | --- |\n| A | 1 |');
  await paste({'text/plain':'编号\t名称\n1\t库存'},'| 编号 | 名称 |\n| --- | --- |\n| 1 | 库存 |');
  await paste({'text/html':'<script>bad()</script><a href="javascript:bad()">文字</a>'},'文字');
  // 仅替换临时 Electron 实例的系统剪贴板边界，保留真实菜单、快捷键与 IPC。
  await f.app().evaluate(({BrowserWindow})=>{
    const target=BrowserWindow.getAllWindows().find(w=>w.isFocused()).webContents;
    for(const action of ['copy','paste','cut'])target[action]=()=>target.executeJavaScript(`
      (()=>{
        const data=new DataTransfer();
        if('${action}'==='paste'){
          data.setData('text/plain','菜单文字');
          data.setData('text/html','<strong>菜单文字</strong>');
        }
        document.activeElement.dispatchEvent(new ClipboardEvent('${action}',{bubbles:true,cancelable:true,clipboardData:data}));
        window.testAction=['${action}',data.getData('text/plain')];
      })()
    `);
  });
  async function menu(title){
    await lines.last().click({button:'right'});
    await f.button(title,page.getByRole('menu',{name:'编辑操作'})).click();
  }
  await key('Control+End');
  await key('Control+Shift+v');
  await until(async()=>(await lines.last().innerText())==='结尾菜单文字','强制纯文本');
  await key('Control+z');
  await menu('粘贴');
  await until(async()=>(await lines.last().innerText()).includes('**菜单文字**'),'右键格式粘贴');
  await key('Control+z');
  await menu('粘贴为纯文本');
  await until(async()=>(await lines.last().innerText()).includes('菜单文字'),'右键纯文本粘贴');
  assert.ok(!(await lines.last().innerText()).includes('**'));
  await key('Control+z');
  await menu('复制');
  await until(()=>page.evaluate(()=>window.testAction?.[0]==='copy'),'右键复制');
  console.log('菜单和强制纯文本通过');
  await f.button('即时预览').click();
  await lines.last().click();
  await paste(formatted,'库存');
  assert.equal(await f.read('查询优化'),doc);
  console.log('编辑模式、实体、格式复制、剪切、粘贴与撤销通过');
}finally{await f.finish()}
