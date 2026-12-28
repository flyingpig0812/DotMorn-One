// WebView2 emulation is scoped to our temporary target. No OS display or IME settings change.
import {native} from './native-harness.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const file='编辑 缩放.md';
await native(async({p,root})=>{
  const cdp=await p.context().newCDPSession(p);
  try {
    for(const scale of [1,1.25,1.5,2]){
      const width=Math.floor(1920/scale),height=Math.floor(1080/scale);
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:false});
      const size=await p.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]);
      console.log('Scale and actual metrics',scale,...size);
      assert.deepEqual(size.slice(0,2),[width,height]);
      assert.ok(Math.abs(size[2]-scale)<0.0001);
      await p.locator('.tool-rail [aria-label="设置"]').click();
      const dialog=p.locator('.modal.prefs');
      await dialog.waitFor();
      for(const page of ['外观与主题','编辑器设置','工具条与侧栏','关于与更新']){
        await dialog.getByRole('button',{name:page,exact:true}).click();
        await dialog.getByRole('heading',{name:page,exact:true}).waitFor();
        if(page==='关于与更新')await dialog.locator('.dt-about').waitFor();
        const dimensions=await dialog.evaluate(node=>{
          const box=node.getBoundingClientRect(),body=node.querySelector('.pref-content');
          const last=[...node.querySelectorAll('button')].find(b=>b.innerText==='保存设置').getBoundingClientRect();
          return {inside:box.left>=-1 && box.top>=-1 && box.right<=innerWidth+1 && box.bottom<=innerHeight+1,
            footer:last.right<=innerWidth+1 && last.bottom<=innerHeight+1 && last.height>0,
            page:document.documentElement.scrollWidth<=innerWidth+1,
            overflow:body.scrollWidth-body.clientWidth};
        });
        assert.ok(dimensions.inside && dimensions.footer && dimensions.page && dimensions.overflow<=1,
          page+' at '+scale+'x '+JSON.stringify(dimensions));
      }
      await dialog.getByRole('button',{name:'取消',exact:true}).click();
      await dialog.waitFor({state:'hidden'});
    }
    await p.locator('[data-item="'+file+'"]').click();
    const editor=p.locator('.primary-group .cm-content').first();
    await editor.click();
    await p.keyboard.press('Control+End');
    const composition=async text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    await composition('pinyin');
    await composition('拼音');
    await cdp.send('Input.insertText',{text:'拼音输入测试 🍃'});
    await p.keyboard.press('Control+s');
    let content;
    for(let n=0;n<100;n++){
      content=await readFile(path.join(root,file),'utf8');
      if(content.includes('拼音输入测试'))break;
      await wait(75);
    }
    assert.equal(content,'前缀 拼音输入测试 🍃');
  }finally{
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await cdp.detach();
  }
},async({root,profile})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,file),'前缀 ');
});
console.log('PASS WebView2 100/125/150/200% emulated DPI, settings fit, Unicode IME composition committed once');
