import assert from 'node:assert/strict';
import {fixture} from './save-fixture.mjs';

const f = await fixture();
try {
  const page = await f.launch(false, 1);
  await f.note('查询优化').click();
  const prefs = await f.settings();
  const nav = prefs.getByRole('navigation', {name:'设置分类'});
  const go = name => f.button(name, nav).click();
  assert.deepEqual(await nav.locator('.pref-group').allTextContents(),
    ['常规','编辑器','文件与数据','连接与扩展','系统']);
  assert.equal(await nav.locator('button').count(), 17);
  assert.equal(await nav.locator('input').count(), 0);
  for (const name of await nav.locator('button[aria-pressed]').allTextContents()) {
    await go(name);
    assert.equal(await prefs.locator('.pref-content>h2').innerText(), name);
    assert.equal(await nav.locator('[aria-pressed=true]').innerText(), name);
  }
  await go('工作区布局');
  await f.button('重置窗口位置',prefs).waitFor();
  await go('Markdown');
  await prefs.getByLabel('新建代码块').waitFor();
  await go('编辑器设置');
  const font = prefs.getByRole('spinbutton',{name:/字号/});
  await prefs.getByLabel('字号（11–32）预设').selectOption('19');
  assert.equal(await font.inputValue(),'19');
  await prefs.getByRole('textbox',{name:'正文字体',exact:true}).fill('Microsoft YaHei');
  await f.button('恢复默认设置',prefs).click();
  await page.getByRole('dialog',{name:'确认操作'}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await font.inputValue(),'19');
  await f.button('保存设置',prefs).click();
  await prefs.waitFor({state:'hidden'});
  await f.settings();
  await go('编辑器设置');
  assert.equal(await font.inputValue(),'19');
  await font.fill('22');
  await f.button('取消',prefs).click();
  await f.settings();
  await go('编辑器设置');
  assert.equal(await font.inputValue(),'19');
  for(const [width,height] of [[1170,800],[820,540]]) {
    await page.setViewportSize({width,height});
    assert.ok(await prefs.evaluate(el=>['nav','.pref-content'].every(q=>{
      const box=el.querySelector(q);
      return box.scrollWidth===box.clientWidth;
    })));
  }
  console.log('五组设置导航、页面定位、字号预设、确认框、保存与取消、滚动范围通过');
} finally { await f.finish(); }
