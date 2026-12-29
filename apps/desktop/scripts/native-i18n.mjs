// WebView2 integration. Each run gets a new profile and a throwaway Markdown vault.
import {nativeSequence} from './native-harness.mjs';
import {readFile, writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';

process.env.DOTMORN_TEST_LOCALE = 'zh-HK';
const file = '设置.md';
const source = '# 设置\n\n- [ ] 任务\n';
const menu = '[data-settings]';
const picker = '.prefs select:has(option[value=en-US])';
const captions = { 'en-US': 'Settings', 'zh-CN': '设置', 'zh-TW': '設定' };

async function checkLocale(p, locale) {
  await p.waitForFunction(([locale, caption]) =>
    document.documentElement.lang === locale &&
    document.querySelector('[data-settings]')?.getAttribute('aria-label') === caption, [locale, captions[locale]]);
}
async function select(p, locale) {
  await p.locator(picker).selectOption(locale);
  await checkLocale(p, locale);
}
async function save(p) {
  await p.locator('.prefs .modal-actions > button.primary').click();
  await p.locator('.prefs').waitFor({state:'hidden'});
}
async function checkSettings(p, locale) {
  await p.locator(menu).click();
  await select(p, locale);
  await save(p);
}

await nativeSequence([
  async ({p,root}) => {
    const lang = await p.locator('html').getAttribute('lang');
    assert.equal(lang,'zh-TW');
    await p.locator('[data-item="设置.md"]').click();
    const cm = p.locator('.primary-group .cm-content').first();
    await cm.waitFor();
    await cm.focus();
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText('草稿 Draft');
    await p.locator('.note-label .dirty-dot').waitFor();
    const original = await cm.elementHandle();
    await p.locator(menu).click();
    assert.equal(await p.locator(picker).inputValue(),'system');
    await select(p, 'zh-TW');
    await select(p, 'en-US');
    await p.locator(picker).press('Escape');
    await checkLocale(p,lang);
    assert.ok(await original.evaluate(n=>n.isConnected),'editor should not be remounted');
    assert.match(await cm.textContent(), /草稿 Draft/);
    assert.equal(await readFile(path.join(root,file),'utf8'),source);
    const cdp = await p.context().newCDPSession(p);
    for (const locale of ['zh-CN','zh-TW','en-US']) {
      await checkSettings(p,locale);
      for (const [i,theme] of ['system','light','dark','lavender'].entries()) {
        await p.locator('.theme-trigger').click();
        await p.locator('.theme-menu [role=menuitemradio]').nth(i).click();
        if(theme!=='system') await p.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
        await checkLocale(p,locale);
        assert.equal(await p.locator('.note-label h1').innerText(),'设置');
      }
      await p.locator(menu).click();
      for (const width of [820,1360]) {
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:720,deviceScaleFactor:1,mobile:false});
        assert.ok(await p.locator('.prefs').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        assert.ok(await p.locator('.pref-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      }
      await cdp.send('Emulation.clearDeviceMetricsOverride');
      await p.locator(picker).press('Escape');
      await p.locator('.prefs').waitFor({state:'hidden'});
    }
    await p.locator(menu).click();
    await p.getByRole('button',{name:'Toolbar & Sidebar', exact:true}).click();
    const labels = await p.locator('.pref-tool label').allTextContents();
    assert.equal(labels.length,16);
    assert.ok(labels.every(text=>text.trim() && !/\p{Script=Han}/u.test(text)));
    await p.locator('.prefs header button').click();
    await p.locator('.prefs').waitFor({state:'hidden'});
    assert.ok(await original.evaluate(n=>n.isConnected));
    assert.equal(await cm.getAttribute('aria-label'),'Markdown editor');
    assert.equal(await p.locator('.cm-live-task').first().getAttribute('aria-label'),'Complete task');
    assert.equal(await readFile(path.join(root,file),'utf8'),source);
    await cm.focus();
    await p.keyboard.press('Control+z');
    await p.waitForFunction(()=>!document.querySelector('.cm-content')?.textContent?.includes('Draft'));
    await p.keyboard.press('Control+y');
    await p.waitForFunction(()=>document.querySelector('.cm-content')?.textContent?.includes('草稿 Draft'));
    await p.locator('.note-save').click();
    await p.locator('.note-label .dirty-dot').waitFor({state:'hidden'});
    const updated=await readFile(path.join(root,file),'utf8');
    assert.equal(updated,source+'草稿 Draft');
    await p.locator('.rail-primary .rail-button').nth(1).click();
    await p.locator('.task-category').first().waitFor();
    await p.locator('.task-tools .rail-button').first().click();
    await p.locator('.st-kpi').first().waitFor();
    console.log('PASS settings, cancel, 12 language/theme combinations, responsive layout, unsaved editor, undo, tasks and statistics');
  },
  async ({p,root}) => {
    await checkLocale(p,'en-US');
    assert.equal(await readFile(path.join(root,file),'utf8'),source+'草稿 Draft');
    await checkSettings(p,'zh-TW');
  },
  async ({p}) => {
    await checkLocale(p,'zh-TW');
    await checkSettings(p,'zh-CN');
    console.log('PASS English and Traditional Chinese survive restart');
    await p.evaluate(()=>localStorage.removeItem('mynode.ui.v2.displayLanguage'));
  },
  async ({p}) => {
    await checkLocale(p,'zh-CN');
    await p.locator(menu).click();
    assert.equal(await p.locator(picker).inputValue(),'zh-CN');
    await p.locator(picker).selectOption('system');
    await checkLocale(p,'zh-TW');
    await save(p);
    console.log('PASS legacy profile stays Simplified until switching to System Default');
  },
],async({root,profile}) => {
  await writeFile(path.join(root,file),source);
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(profile,'save-settings.json'),JSON.stringify({
    automatic:false,seconds:3,protect:true,prompt:true,showStatus:true
  }));
});
