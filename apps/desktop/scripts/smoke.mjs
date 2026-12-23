import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const packaged = process.argv[2];
const temp = await mkdtemp(path.join(tmpdir(), 'MyNode-smoke-'));
const vault = path.join(temp, '中文 测试库');
const profile = path.join(temp, 'profile');
await mkdir(vault);
const noteFile = path.join(vault, '技术笔记.md');
const copyFile = path.join(vault, '技术笔记（副本）.md');
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lVcAAAAASUVORK5CYII=';
const content = '# 中文标题\n\n技术内容\n\n```javascript\nconst ok = true;\n```\n\n![示例图片](图片.png)\n';
await writeFile(path.join(vault, '图片.png'), Buffer.from(image, 'base64'));

function launch() {
  return electron.launch({
    executablePath: packaged ? path.resolve(packaged) : require('electron'),
    args: [...(packaged ? [] : ['.']), '--user-data-dir=' + profile],
    timeout: 25000,
  });
}

let app;
try {
  app = await launch();
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(9000);
  // 只替换原生选目录对话框的结果。其余步骤经过真实渲染界面、IPC 和磁盘。
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
  }, vault);

  await page.getByRole('button', { name: '选择文件夹' }).click();
  await page.getByRole('button', { name: '新建第一篇笔记' }).click();
  await page.getByLabel('笔记名称').fill('技术笔记');
  await page.getByRole('button', { name: '创建', exact: true }).click();

  const editor = page.getByLabel('Markdown 编辑器');
  await editor.click();
  await editor.evaluate((element, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: data }));
  }, content);
  await page.keyboard.press('Control+s');
  await page.getByRole('status').filter({ hasText: '已保存到本地' }).waitFor();
  assert.equal(await readFile(noteFile, 'utf8'), content);

  await page.getByRole('button', { name: '分栏', exact: true }).click();
  await page.getByRole('heading', { name: '中文标题' }).waitFor();
  await page.locator('code.hljs .hljs-keyword').first().waitFor();
  const picture = page.getByRole('img', { name: '示例图片' });
  await picture.waitFor();
  await page.waitForFunction(() => document.querySelector('img[alt="示例图片"]')?.naturalWidth === 1);
  await page.getByRole('complementary', { name: '笔记大纲' }).getByRole('button', { name: '中文标题' }).click();

  // 模式切换不得丢掉编辑器撤销栈。
  await editor.press('Control+End');
  await page.keyboard.insertText('待撤销');
  await page.getByRole('button', { name: '阅读', exact: true }).click();
  await page.getByRole('button', { name: '源码', exact: true }).click();
  await editor.press('Control+z');
  await page.getByRole('status').filter({ hasText: '已保存到本地' }).waitFor();

  await writeFile(noteFile, '# 外部修改\n');
  await page.getByText('# 外部修改', { exact: true }).waitFor();
  await editor.press('Control+End');
  await page.keyboard.insertText('编辑中的草稿');
  await chmod(noteFile, 0o444);
  try {
    await page.keyboard.press('Control+s');
    await page.getByRole('status').filter({ hasText: '保存失败' }).waitFor();
    assert.equal(await readFile(noteFile, 'utf8'), '# 外部修改\n');
    await page.getByText('编辑中的草稿', { exact: true }).waitFor();
  } finally {
    await chmod(noteFile, 0o666);
  }

  await writeFile(noteFile, '# 外部版本保留\n');
  await page.getByRole('alert').getByText('磁盘上的笔记已修改').waitFor();
  await page.getByRole('button', { name: '另存副本' }).click();
  await page.getByRole('button', { name: '创建', exact: true }).click();
  await page.getByRole('heading', { name: '技术笔记（副本）', exact: true }).waitFor();
  assert.equal(await readFile(noteFile, 'utf8'), '# 外部版本保留\n');
  assert.equal(await readFile(copyFile, 'utf8'), '# 外部修改\n编辑中的草稿');

  await editor.press('Control+End');
  await page.keyboard.insertText('，关闭时保存');
  await app.evaluate(({app})=>app.quit());
  await page.getByRole('dialog', { name: '还有未保存的修改' }).waitFor();
  await Promise.all([
    page.waitForEvent('close'),
    page.getByRole('button', { name: '保存并关闭' }).click(),
  ]);
  await app.close();
  app = undefined;
  assert.equal(await readFile(copyFile, 'utf8'), '# 外部修改\n编辑中的草稿，关闭时保存');

  app = await launch();
  const reopened = await app.firstWindow();
  reopened.setDefaultTimeout(9000);
  await reopened.getByRole('button', { name: '技术笔记（副本）', exact: true }).click();
  await reopened.getByText('编辑中的草稿，关闭时保存', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await app.close();
  app = undefined;
  console.log(packaged ? 'Windows portable smoke test passed.' : 'Electron development smoke test passed.');
} finally {
  const process = app?.process();
  if (process && process.exitCode === null && !process.signalCode) {
    const exited = new Promise(resolve => process.once('exit', resolve));
    await app.evaluate(({ app }) => app.exit(0)).catch(() => process.kill());
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 3000).unref())]);
    if (process.exitCode === null && !process.signalCode) process.kill();
  }
  await rm(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
}
