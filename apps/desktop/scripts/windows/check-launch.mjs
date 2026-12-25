import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fixture } from '../save-fixture.mjs';
const expected = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version;
const f = await fixture();
try {
  const p = await f.launch();
  await f.note('查询优化').click();
  const settings = await f.settings();
  await f.button('关于与更新', settings).click();
  const version = await f.app().evaluate(({ app }) => app.getVersion());
  assert.equal(version, expected);
  await settings
    .getByText('DotMorn One ' + version, { exact: false })
    .first()
    .waitFor();
  await settings.getByText('第三方组件许可',{exact:true}).click();
  await settings.locator('pre').filter({hasText:'Copyright (c) 2026 Nodable'}).first().waitFor();
  await settings.getByText('第三方组件许可',{exact:true}).click();
  await f.button('检查更新',settings).waitFor();
  await f.button('更新方式',settings).click();
  await settings.getByRole('option',{name:'手动更新'}).click();
  await settings.getByText('仅在你点击检查更新时访问 GitHub。').waitFor();
  await f.button('取消', settings).click();
  await f.edit('候选程序离线启动');
  await p.keyboard.press('Control+s');
  await p.waitForFunction(() => !document.querySelector('.note-label .dirty-dot'));
  assert.ok((await f.read('查询优化')).includes('候选程序离线启动'));
  console.log(version, '离线启动、关于、更新设置与保存通过');
} finally {
  await f.finish();
}
