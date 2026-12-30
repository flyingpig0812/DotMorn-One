// WebView2 acceptance with a throwaway workspace. No personal settings or notes are opened.
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {nativeSequence} from './native-harness.mjs';

const initial = ['newNote', 'daily', 'graph', 'attachments'];
const appearance = 'mynode.ui.v2.appearance';
const shortcuts = '[data-shortcut]';
const menu = '[role="menu"][data-kind=rail]';
const more = '[data-more-tools]';
const item = id => '[data-shortcut="' + id + '"] .rail-button';
const order = async p => p.locator(shortcuts).evaluateAll(nodes => nodes.map(el => el.dataset.shortcut));
const ensureOrder = async (p, expected) => {
  await p.waitForFunction(([sel, ids]) => [...document.querySelectorAll(sel)].map(el => el.dataset.shortcut).join() === ids.join(),
    [shortcuts,expected], {timeout:4500}).catch(() => {});
  assert.deepEqual(await order(p), expected);
};
const noPopup = p => p.locator(menu).waitFor({state:'hidden'});
async function picture(p, name) {
  if (!process.env.DOTMORN_RAIL_SHOTS) return;
  const folder = process.env.DOTMORN_RAIL_SHOTS;
  await mkdir(folder, {recursive:true});
  const options = {path:path.join(folder, name + '.png'), animations:'disabled', scale:'css'};
  if (name.startsWith('settings')) await p.locator('.prefs').screenshot(options);
  else await p.screenshot({...options,clip:{x:0,y:0,width:472,height:Math.min(832, await p.evaluate(()=>innerHeight))}});
}

async function expand(p) {
  const toggle = p.locator('.navigation-heading button');
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await p.locator('.rail-create-menu').waitFor();
  await p.waitForTimeout(240);
}

async function popup(p) {
  await p.locator(more).click();
  await p.locator(menu).waitFor();
  assert.ok(await p.locator(menu).evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.top>=0 && r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight && el.scrollWidth<=el.clientWidth+1;
  }));
}

async function pinAndMove({p}) {
  await expand(p);
  await ensureOrder(p,initial);
  await p.locator(item('newNote')).click();
  await p.locator('.new-entry input').press('Escape');
  await p.locator('.rail-create-menu').click();
  await picture(p, 'create');
  assert.equal(await p.locator('.rail-create-menu').evaluate(el=>getComputedStyle(el).color), 'rgb(255, 255, 255)');
  assert.deepEqual(await p.locator(menu+' [data-open]').evaluateAll(els=>els.map(n=>n.dataset.open)), ['newNote','canvas','bases']);
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.locator('.new-entry[aria-label="新建数据库"] input').press('Escape');
  await p.locator('.rail-create-menu').click();
  await p.locator(menu+' [data-open=canvas]').click();
  await p.locator('.new-entry[aria-label="新建白板"] input').press('Escape');
  await popup(p);
  await p.locator('[data-open=properties]').hover();
  await picture(p, 'more');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.pin),'canvas');
  await p.keyboard.press('ArrowLeft');
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.open),'canvas');
  assert.equal(await p.locator(menu+' [data-pin]').count(), 6);
  await p.keyboard.press('Escape');
  await noPopup(p);
  assert.equal(await p.locator(more).evaluate(el=>el===document.activeElement),true);
  await popup(p);
  await p.locator(more).click();
  await noPopup(p);
  await popup(p);
  await p.locator('.rail-primary .rail-button').first().click();
  await noPopup(p);
  await popup(p);
  await p.locator('[data-open=properties]').click();
  await p.getByRole('region',{name:'笔记属性'}).waitFor();
  assert.equal(await p.locator(more).getAttribute('aria-pressed'),'true');
  await popup(p);
  await p.locator('[data-open=properties]').hover();
  await p.locator('[data-pin=properties]').click();
  await ensureOrder(p,[...initial,'properties']);
  assert.equal(await p.locator(item('properties')).getAttribute('aria-pressed'),'true');
  assert.equal(await p.locator(more).getAttribute('aria-pressed'),'false');
  await p.locator(item('properties')).click({button:'right'});
  await picture(p, 'context');
  await p.locator(menu).getByText('上移',{exact:true}).click();
  await ensureOrder(p,['newNote','daily','graph','properties','attachments']);
  await p.locator(item('properties')).press('Shift+F10');
  await p.locator(menu).getByText('下移',{exact:true}).click();
  await ensureOrder(p,[...initial,'properties']);
  await p.locator(item('properties')).click({button:'right'});
  await p.locator('[data-unpin=properties]').click();
  await ensureOrder(p,initial);
  await p.locator(item('attachments')).dragTo(p.locator(item('daily')));
  await ensureOrder(p,['newNote','attachments','daily','graph']);
  assert.equal(await p.locator(more).getAttribute('aria-pressed'),'true', 'drop must not activate a shortcut');
  await p.locator(item('newNote')).click({button:'right'});
  await p.locator('[data-reset-rail]').click();
  await ensureOrder(p,initial);
  console.log('PASS create, menu focus, clicks, selection, pin, context commands, drag and reset');

  await popup(p);
  await p.locator('[data-customize-rail]').click();
  await p.locator('.prefs .pref-rail').waitFor();
  await picture(p, 'settings');
  const graph = p.locator('[data-rail-id=graph] input');
  await graph.uncheck();
  await ensureOrder(p,['newNote','daily','attachments']);
  await p.locator('.prefs header button').click();
  await ensureOrder(p,initial);
  await popup(p);
  await p.locator('[data-customize-rail]').click();
  await p.locator('[data-rail-id=canvas] input').check();
  await p.locator('[data-rail-id=canvas] button').first().click();
  await ensureOrder(p,['newNote','daily','graph','canvas','attachments']);
  await p.locator('.prefs .modal-actions button.primary').click();
  await p.locator('.prefs').waitFor({state:'hidden'});
  await p.locator('.rail-primary .rail-button').nth(1).click();
  await p.locator('.task-tools .rail-button').first().waitFor();
  assert.equal(await p.locator(more).count(),0);
  await p.locator('.rail-primary .rail-button').first().click();
  await p.locator(more).waitFor();
  await p.locator('.navigation-heading button').click();
  await p.locator('.app.rail-collapsed').waitFor();
  await p.waitForTimeout(240);
  assert.equal(await p.locator('.rail-create-menu').isVisible(),false);
  await p.locator(item('newNote')).press('ArrowDown');
  await p.locator('[data-open=bases]').waitFor();
  await p.keyboard.press('Escape');
  await popup(p);
  await picture(p, 'compact');
  await p.keyboard.press('Escape');
  await expand(p);
  console.log('PASS preview, rollback, save, task isolation, icons-only and keyboard creation');
}

async function checkLanguages({p, root}) {
  await expand(p);
  await ensureOrder(p,['newNote','daily','graph','canvas','attachments']);
  const cdp=await p.context().newCDPSession(p);
  for(const [lang, title] of [['en-US','More Tools'],['zh-TW','更多工具'],['zh-CN','更多工具']]){
    await p.locator('[data-settings]').click();
    await p.locator('.prefs select:has(option[value=en-US])').selectOption(lang);
    await p.waitForFunction(lang=>document.documentElement.lang===lang,lang);
    await p.locator('.prefs .modal-actions button.primary').click();
    await p.locator('.prefs').waitFor({state:'hidden'});
    assert.equal(await p.locator(more).getAttribute('aria-label'), title);
    await p.locator('.rail-create-menu').click();
    const canvas = p.locator('[data-open=canvas]');
    const caption = await canvas.innerText();
    await canvas.click();
    const input = p.locator('.new-entry input');
    await input.waitFor();
    assert.equal(await input.getAttribute('placeholder'),caption);
    assert.equal(await input.getAttribute('aria-label'),{'en-US':'Canvas name','zh-TW':'白板名稱','zh-CN':'白板名称'}[lang]);
    await input.press('Escape');
    for (const [i,theme] of ['system','light','dark','lavender'].entries()){
      await p.locator('.theme-trigger').click();
      await p.locator('.theme-menu [role=menuitemradio]').nth(i).click();
      if (i) await p.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
      await popup(p);
      if (i===2) await picture(p,lang+'-dark');
      if (lang==='en-US') assert.doesNotMatch(await p.locator(menu).innerText(),/\p{Script=Han}/u);
      await p.keyboard.press('Escape');
    }
  }
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:760,height:424,deviceScaleFactor:1,mobile:false});
  await popup(p);
  await p.keyboard.press('End');
  assert.equal(await p.locator('[data-customize-rail]').evaluate(el=>el===document.activeElement),true);
  await p.keyboard.press('Escape');
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  assert.equal(await readFile(path.join(root,'侧栏测试.md'),'utf8'),'# Test\n');
  // Simulate a pre-pin profile and reopen it with a hidden daily note.
  await p.evaluate(key => localStorage.setItem(key, JSON.stringify({rail:['今天的日记','新建笔记','笔记属性'], dense:true})),appearance);
  console.log('PASS restart, three languages, four themes, small window and unchanged Markdown');
}

async function legacy({p}) {
  await ensureOrder(p,['graph','attachments']);
  await popup(p);
  await p.locator('[data-pin=newNote]').click();
  await ensureOrder(p,['graph','attachments','newNote']);
  assert.equal(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)).dense,appearance),true);
  for(const id of await order(p)) {
    await p.locator(item(id)).click({button:'right'});
    await p.locator('[data-unpin='+id+']').click();
  }
  await ensureOrder(p,[]);
  await popup(p);
  assert.equal(await p.locator(menu+' [data-pin]').count(),10);
  await p.keyboard.press('Escape');
  await p.locator(more).click({button:'right'});
  await p.locator('[data-reset-rail]').click();
  await ensureOrder(p,initial);
  console.log('PASS legacy hidden tools, re-pin, empty sidebar, reset and preservation of other preferences');
}

await nativeSequence([pinAndMove,checkLanguages,legacy],async({root,profile})=>{
  await writeFile(path.join(root,'侧栏测试.md'),'# Test\n');
  await writeFile(path.join(profile,'appearance.json'),JSON.stringify({theme:'lavender'}));
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
});
