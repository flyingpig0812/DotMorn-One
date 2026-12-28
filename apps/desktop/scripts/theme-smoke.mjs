import {eventually} from './eventually.mjs';
import { chooseTheme } from './choose-theme.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const packaged = process.argv[2];
const screenshot = process.argv[3];
const temporary = await mkdtemp(path.join(tmpdir(), 'MyNode-theme-'));
const vault = path.join(temporary, '示例笔记库');
const profile = path.join(temporary, 'profile');
const note = path.join(vault, '项目记录.md');
const board = path.join(vault, '工作白板.canvas');
const fence = '\x60\x60\x60';
const content = ['# 项目记录', '', '记录当前的验证结果。', '', '- [ ] 完成一次回归测试', '',
  '## 查询示例', '', fence + 'mysql', 'SELECT item_id FROM items;', fence, ''].join('\n');
await mkdir(vault);
await writeFile(note, content);
await writeFile(board, JSON.stringify({
  nodes: [{ id: 'note', type: 'text', text: '记录项目进展', x: -110, y: -70, width: 220, height: 140 }],
  edges: [],
}));

function launch() {
  return electron.launch({
    executablePath: packaged ? path.resolve(packaged) : require('electron'),
    args: [...(packaged ? [] : ['.']), '--user-data-dir=' + profile],
    timeout: 25000,
  });
}

async function theme(page, value) {
  const isLight = value !== 'dark';
  const paper = isLight ? 'rgb(255, 255, 255)' : 'rgb(28, 28, 28)';
  const panel = value === 'lavender' ? 'rgb(242, 243, 247)' : isLight ? 'rgb(244, 244, 244)' : 'rgb(40, 40, 40)';
  await page.waitForFunction(({ value, paper, panel }) => {
    const root = document.documentElement;
    const hasBackground = (selector, background) => {
      const element = document.querySelector(selector);
      return element && getComputedStyle(element).backgroundColor === background;
    };
    return root.dataset.theme === value && root.dataset.mode === (value === 'dark' ? 'dark' : 'light') &&
      getComputedStyle(root).colorScheme === root.dataset.mode &&
      hasBackground('.work', paper) && hasBackground('.workbench-bar', panel) &&
      hasBackground('.tool-rail', panel);
  }, { value, paper, panel });
}

async function nativePaper(app) {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBackgroundColor().slice(0, 7).toLowerCase());
}

async function checkWindowControls(page, hoverColor) {
  if (process.platform !== 'win32') return;
  const buttons = page.getByRole('group', { name: '窗口控制' }).getByRole('button');
  assert.equal(await buttons.count(), 3);
  const geometry = element => {
    const style = getComputedStyle(element);
    return [style.width, style.height, style.borderRadius, style.color];
  };
  const reference = await page.locator('.main-tab-host').getByTitle('已打开标签列表', { exact: true }).evaluate(geometry);
  for (const button of await buttons.all()) {
    assert.deepEqual(await button.evaluate(geometry), reference);
    await button.hover();
    const isClose = await button.getAttribute('aria-label') === '关闭窗口';
    assert.equal(await button.evaluate(el => getComputedStyle(el).backgroundColor), isClose ? 'rgb(196, 43, 28)' : hoverColor);
    if (isClose) assert.equal(await button.evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    await page.mouse.move(35, 110);
    assert.equal(await button.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  }
}

let app;
try {
  app = await launch();
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await app.evaluate(({ BrowserWindow, dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    if (process.platform === 'win32') return;
    const window = BrowserWindow.getAllWindows()[0];
    const setOverlay = window.setTitleBarOverlay.bind(window);
    window.setTitleBarOverlay = (options) => {
      setOverlay(options);
      window.lastTestOverlay = options;
    };
  }, vault);

  await theme(page, 'dark');
  assert.equal(await nativePaper(app), '#1c1c1c');
  await checkWindowControls(page, 'rgb(62, 62, 62)');
  await chooseTheme(page, '浅色');
  await theme(page, 'light');
  await eventually(page,async () => await window.desktop.getTheme() === 'light');
  assert.equal(await nativePaper(app), '#ffffff');
  if (process.platform === 'win32') {
    assert.equal(await page.evaluate(() => navigator.windowControlsOverlay.visible), false);
    await checkWindowControls(page, 'rgb(233, 233, 233)');
  } else {
    assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].lastTestOverlay),
      { color: '#f4f4f4', symbolColor: '#242424', height: 40 });
  }
  await page.getByRole('heading', { name: '打开你的笔记库', exact: true }).waitFor();

  await page.getByRole('button', { name: '选择文件夹' }).click();
  const sidebar = page.getByRole('navigation', { name: '笔记' });
  await sidebar.getByRole('button', { name: '项目记录', exact: true }).click();
  const editor = page.getByLabel('Markdown 编辑器');
  const keyword = editor.locator('.hljs-keyword').getByText('SELECT', { exact: true });
  await keyword.waitFor();
  const color = () => keyword.evaluate((element) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
    return getComputedStyle(text.parentElement).color;
  });
  assert.equal(await color(), 'rgb(166, 38, 53)');

  const activeTab = page.getByRole('tab', { name: '项目记录', exact: true, selected: true });
  await editor.press('Control+End');
  const draft = '主题切换前的未保存文字';
  await page.keyboard.insertText(draft);
  await page.getByRole('status').filter({ hasText: '未保存' }).waitFor();

  await page.getByRole('button', { name: '切换左侧栏', exact: true }).click();
  await sidebar.waitFor({ state: 'hidden' });
  await chooseTheme(page, '深色');
  await theme(page, 'dark');
  assert.equal(await color(), 'rgb(244, 112, 103)');
  assert.equal(await nativePaper(app), '#1c1c1c');
  await activeTab.waitFor();
  await editor.getByText(draft, { exact: true }).waitFor();
  assert.equal(await readFile(note, 'utf8'), content);

  await chooseTheme(page, '浅色');
  await theme(page, 'light');
  await editor.press('Control+z');
  await editor.getByText(draft, { exact: true }).waitFor({ state: 'hidden' });
  await page.getByRole('toolbar', { name: 'Markdown 编辑工具条' }).getByRole('button', { name: '重做', exact: true }).click();
  await editor.getByText(draft, { exact: true }).waitFor();
  assert.equal(await readFile(note, 'utf8'), content);

  await page.getByRole('button', { name: '切换左侧栏', exact: true }).click();
  await sidebar.waitFor();
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  const search = page.getByRole('dialog', { name: '搜索笔记' });
  assert.equal(await search.evaluate((dialog) => getComputedStyle(dialog).backgroundColor), 'rgb(244, 244, 244)');
  await search.getByRole('button', { name: '关闭搜索', exact: true }).click();
  await editor.press('Control+s');
  await page.getByRole('status').filter({ hasText: '已保存到本地' }).waitFor();
  assert.equal(await readFile(note, 'utf8'), content + draft);
  await editor.locator('.cm-line').filter({ hasText: 'SELECT item_id FROM items;' }).click();
  const language = page.getByRole('combobox', { name: '代码语言' });
  await language.waitFor();
  assert.equal(await language.evaluate((select) => getComputedStyle(select).backgroundColor), 'rgb(244, 244, 244)');
  if (screenshot) await page.screenshot({ path: path.resolve(screenshot) });

  await page.getByRole('button', { name: '显示附件', exact: true }).click();
  await sidebar.getByRole('button', { name: '工作白板', exact: true }).click();
  await page.getByRole('region', { name: '白板', exact: true }).waitFor();
  assert.equal(await page.locator('.canvas-card').evaluate((card) => getComputedStyle(card).backgroundColor), 'rgb(244, 244, 244)');
  await page.getByRole('button', { name: /^任务清单/ }).click();
  await page.getByRole('button', { name: '笔记待办', exact: true }).click();
  await page.getByRole('region', { name: '任务清单', exact: true }).getByText('完成一次回归测试', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await app.close();
  app = undefined;
  assert.deepEqual(JSON.parse(await readFile(path.join(profile, 'appearance.json'), 'utf8')), { theme: 'light' });

  app = await launch();
  const reopened = await app.firstWindow();
  await theme(reopened, 'light');
  assert.equal(await nativePaper(app), '#ffffff');
  await reopened.getByRole('button', { name: '笔记', exact: true }).click();
  await reopened.getByRole('navigation', { name: '笔记' }).getByRole('button', { name: '项目记录', exact: true }).click();
  await reopened.getByLabel('Markdown 编辑器').getByText(draft, { exact: true }).waitFor();
  const trigger = reopened.getByRole('button', { name: '切换主题', exact: true });
  const menu = reopened.getByRole('menu', { name: '颜色主题' });
  await trigger.click();
  await menu.waitFor();
  await reopened.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  await trigger.click();
  await menu.waitFor();
  await reopened.getByLabel('Markdown 编辑器').getByText(draft, { exact: true }).click();
  await menu.waitFor({ state: 'hidden' });
  await theme(reopened, 'light');
  await reopened.getByRole('button', { name: '收起导航', exact: true }).click();
  await trigger.click();
  await reopened.keyboard.press('End');
  await reopened.keyboard.press('Enter');
  await theme(reopened, 'lavender');
  assert.equal(await nativePaper(app), '#ffffff');
  await trigger.click();
  await reopened.keyboard.press('Escape');
  await reopened.keyboard.press('Control+,');
  const prefs = reopened.getByRole('dialog', { name: '设置', exact: true });
  // 只在本次临时目录里导出，验证同一份 JSON 可通过偏好迁移重新载入。
  const exported = path.join(temporary, 'DotMorn-One-preferences.json');
  await app.evaluate(({ session }, file) => {
    session.defaultSession.once('will-download', (_event, item) => item.setSavePath(file));
  }, exported);
  const prefButton = name => prefs.getByRole('button', { name, exact: true });
  await prefButton('偏好迁移').click();
  await prefButton('导出偏好').click();
  for (let i = 0; i < 80; i++) {
    if (await readFile(exported, 'utf8').catch(() => '')) break;
    await reopened.waitForTimeout(50);
  }
  assert.equal(JSON.parse(await readFile(exported, 'utf8')).theme, 'lavender');
  await prefButton('外观与主题').click();
  await prefs.locator('[data-palette=light]').click();
  await theme(reopened, 'light');
  await prefButton('偏好迁移').click();
  await prefs.getByLabel('导入偏好', { exact: true }).setInputFiles(exported);
  await prefButton('载入预览，保存设置后生效').click();
  await theme(reopened, 'lavender');
  await prefs.locator('[data-palette=dark]').click();
  await theme(reopened, 'dark');
  await prefs.getByRole('button', { name: '取消', exact: true }).click();
  await theme(reopened, 'lavender');
  await app.close();
  app = undefined;
  assert.deepEqual(JSON.parse(await readFile(path.join(profile, 'appearance.json'), 'utf8')), { theme: 'lavender' });
  app = await launch();
  const third = await app.firstWindow();
  await theme(third, 'lavender');
  await chooseTheme(third, '深色');
  await theme(third, 'dark');
  await app.close();
  app = undefined;
  assert.deepEqual(JSON.parse(await readFile(path.join(profile, 'appearance.json'), 'utf8')), { theme: 'dark' });

  console.log(packaged ? 'Windows portable theme test passed.' : 'Electron theme test passed.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (app?.process().exitCode === null) {
    await app.evaluate(({ app }) => app.exit(1)).catch(() => app.process().kill());
  }
  await rm(temporary, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 });
}
