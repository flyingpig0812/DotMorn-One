// Debug phone adapter in a real WebView2 shell. The native Android / iOS
// picker and system key stores are verified separately on each platform.
import assert from 'node:assert/strict';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {nativeSequence} from './native-harness.mjs';
import {mockStorage} from './sync-fixture.ts';

const sample='中文目录/草稿.md';
const seed='# 原文\r\n\r\n桌面内容 🔍\r\n';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const tab=(p,name)=>p.locator('.phone-nav').getByRole('button',{name,exact:true}).click();
const shot=async(p,state)=>{
  const info=await p.evaluate(()=>Array.from(document.querySelectorAll('.phone,.phone-nav,.phone-main,.phone-editor,.phone-bar,.phone-sync,.phone-themes,.phone-pair')).filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.scrollWidth,e.clientWidth]));
  assert.deepEqual(info,[],state+' overflow');
  if(process.env.DOTMORN_CAPTURE_PHONE)await p.screenshot({path:'../../.verify/'+state+'.png'});
};
async function viewport(p,os){
  const debug=await p.context().newCDPSession(p);
  await debug.send('Emulation.setDeviceMetricsOverride',{width:os==='ios'?390:360,height:os==='ios'?844:740,deviceScaleFactor:1,mobile:true});
  assert.equal(await p.locator('html').getAttribute('data-mobile'),os);
  await button(p,'今日笔记').waitFor();
}
async function prepare({profile}){
  const dest=path.join(profile,'External',sample);
  await mkdir(path.dirname(dest),{recursive:true});
  await writeFile(dest,seed);
  await writeFile(path.join(profile,'External','.hidden.md'),'skip me');
  await writeFile(path.join(profile,'External','test.bin'),'skip me');
}
for(const os of ['android','ios']){
  process.env.DOTMORN_TEST_MOBILE=os;
  const server=await mockStorage();
  let imported;
  try{
    await nativeSequence([async({p,profile,invoke})=>{
      await viewport(p,os);
      const root=path.join(profile,'Libraries','Local');
      const loc=path.join(root,'手机记录.md');
      await assert.rejects(invoke('vault:choose'),/未开放/);
      await assert.rejects(invoke('mcp:manage',{kind:'status'}),/未开放/);
      await assert.rejects(invoke('sync:run',root,{kind:'configure',config:{provider:'git'}}),/未开放/);
      await tab(p,'我的');
      await button(p,'浅紫').click();
      await p.locator('html[data-theme=lavender]').waitFor();
      await p.locator('select[aria-label="同步方式"]:enabled').waitFor();
      await shot(p,os+'-settings');
      await tab(p,'笔记');
      await button(p,'新建笔记').click();
      await p.getByLabel('笔记名称').fill('手机记录');
      await button(p,'新建').click();
      const body=p.locator('.phone-doc .cm-content');
      await body.click();
      await p.keyboard.insertText('# 移动编辑\n- [ ] 第一项\n正文汉字 🚀\n');
      await p.locator('.phone-tools input').setInputFiles({name:'插图.png',mimeType:'image/png',buffer:png});
      await p.waitForFunction(()=>document.querySelector('.phone-doc')?.textContent.includes('插图.png'));
      await button(p,'保存笔记').click();
      await p.getByText('已保存',{exact:true}).waitFor();
      await shot(p,os+'-write');
      await button(p,'预览笔记').click();
      await p.locator('.phone-reading h1').waitFor();
      await p.waitForFunction(()=>document.querySelector('.phone-reading img')?.naturalWidth===1);
      await button(p,'编辑正文').click();
      await button(p,'返回笔记').click();
      await button(p,'今日笔记').waitFor();
      assert.match(await readFile(loc,'utf8'),/正文汉字 🚀/);
      await p.getByLabel('搜索笔记').fill('正文汉字');
      await p.locator('.phone-note').filter({hasText:'手机记录'}).waitFor();
      await shot(p,os+'-search');
      await button(p,'今日笔记').click();
      await body.click();
      await p.keyboard.insertText('随手记');
      await button(p,'返回笔记').click();
      await button(p,'今日笔记').waitFor();
      assert.equal((await readdir(path.join(root,'Daily'))).length,1);
      await tab(p,'任务');
      await p.getByLabel('新任务').fill('验收移动端');
      await button(p,'添加任务').click();
      await p.getByRole('checkbox',{name:/验收移动端/}).click();
      await p.getByRole('button',{name:/已完成 · 1/}).waitFor();
      await tab(p,'统计');
      await p.locator('.phone-metrics').getByText('1 项',{exact:true}).waitFor();
      await p.locator('.phone-note').filter({hasText:'验收移动端'}).waitFor();
      await p.getByLabel('查看完成日期').fill('2020-01-01');
      await p.getByText('这一天没有完成记录。').waitFor();
      await p.getByLabel('查看完成日期').fill('');
      await p.locator('.phone-note').filter({hasText:'验收移动端'}).waitFor();
      for(let i=0;i<3;i++){
        await shot(p,os+'-'+await p.locator('html').getAttribute('data-theme')+'-stats');
        const before=await p.locator('html').getAttribute('data-theme');
        await button(p,'切换主题').click();
        await p.waitForFunction(t=>document.documentElement.dataset.theme!==t,before);
      }
      await tab(p,'笔记');
      await p.locator('.phone-note').filter({hasText:'手机记录'}).click();
      await body.click();
      await writeFile(loc,'外部录入\n');
      await p.keyboard.insertText('冲突编辑');
      await button(p,'保存笔记').click();
      await button(p,'另存副本').click();
      await p.locator('.phone-editor .phone-bar strong').filter({hasText:'副本'}).waitFor();
      await button(p,'返回笔记').click();
      await button(p,'今日笔记').waitFor();
      assert.equal(await readFile(loc,'utf8'),'外部录入\n');
      await tab(p,'我的');
      const provider=p.getByLabel('同步方式');
      await provider.selectOption('webdav');
      await p.getByLabel('WebDAV 地址').fill(server.endpoint+'/dav');
      await p.getByLabel('用户名').fill('loopback');
      await p.getByLabel('WebDAV 密码').fill(randomUUID());
      await button(p,'保存设置').click();
      await button(p,'创建远端目录').click();
      await button(p,'预览同步').click();
      await button(p,'执行本次同步').click();
      await button(p,'预览同步').waitFor();
      await p.locator('.phone-sync fieldset:enabled').waitFor();
      assert.ok(server.files.has('DotMorn-One/手机记录.md'));
      await button(p,'选择并授权目录').click();
      await button(p,'导入副本').click();
      await p.locator('.phone-note').filter({hasText:'草稿'}).click();
      imported=(await invoke('mobile:libraries')).current;
      assert.notEqual(imported,'Local');
      await body.click();
      const ime=await p.context().newCDPSession(p);
      await ime.send('Input.imeSetComposition',{text:'手机',selectionStart:2,selectionEnd:2});
      await body.filter({hasText:'手机'}).waitFor();
      await ime.send('Input.insertText',{text:'手机写入'});
      await body.filter({hasText:'手机写入'}).waitFor();
      // No trailing space, tap, blur or manual save is allowed before checking the file.
      await p.locator('.phone-editor .phone-bar small').filter({hasText:'已保存'}).waitFor({timeout:9000});
      assert.match(await readFile(path.join(profile,'Libraries',imported,sample),'utf8'),/手机写入/);
      await ime.detach();
      await button(p,'返回笔记').click();
      await button(p,'今日笔记').waitFor();
      const local=path.join(profile,'Libraries',imported,sample);
      const contents=await readFile(local,'utf8');
      assert.match(contents,/手机写入/);
      assert.match(contents,/\r\n/);
      assert.equal(await readFile(path.join(profile,'External',sample),'utf8'),seed);
      await tab(p,'我的');
      await button(p,'导出新目录').click();
      await p.getByText(/已导出 1 个文件到/).waitFor();
      const dest=(await readdir(path.join(profile,'External'))).find(n=>n.startsWith('DotMorn-'));
      assert.equal(await readFile(path.join(profile,'External',dest,sample),'utf8'),contents);
      await button(p,'取消目录授权').click();
      await button(p,'选择并授权目录').waitFor();
      await assert.rejects(invoke('mobile:import',path.dirname(path.dirname(local))),/授权/);
    },async({p,invoke})=>{
      await viewport(p,os);
      assert.equal((await invoke('mobile:libraries')).current,imported);
      await p.locator('.phone-note').filter({hasText:'草稿'}).click();
      await p.locator('.phone-doc .cm-content').filter({hasText:'手机写入'}).waitFor();
      await button(p,'返回笔记').click();
      await button(p,'今日笔记').waitFor();
      await tab(p,'我的');
      await button(p,'选择并授权目录').waitFor();
      await p.locator('.phone-folder').getByRole('button',{name:'选择并授权目录'}).waitFor();
      await p.locator('.phone-note').filter({hasText:'我的笔记'}).click();
      await p.locator('.phone-note').filter({hasText:'手机记录'}).first().waitFor();
      await shot(p,os+'-restore');
    }],prepare);
    console.log(os,'WebView2 prototype OK: edit/image, task, statistics, conflict, WebDAV, copy, revoke, restart');
  }finally{server.close()}
}
