import { BrowserWindow, clipboard, ClipboardItem, dialog } from 'electron';
import { deliver, planTransfer, verifyPlan, type Plan } from './transfer.ts';
import type { Vault } from './vault.ts';
import type { TransferRequest, TransferResult } from '../shared/transfer.ts';
import { promises as fs } from 'node:fs';

let plan: Plan | undefined;
export function clearTransfer() {
  plan = undefined;
}
async function print(plan: Plan) {
  const page = new BrowserWindow({
    width: 860,
    height: 1000,
    show: false,
    webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, javascript: false },
  });
  try {
    page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    page.webContents.on('will-navigate', (event) => event.preventDefault());
    await page.loadURL('data:text/html;charset=UTF-8;base64,' + Buffer.from(plan.html!).toString('base64'));
    const paper = plan.request.paper;
    if (plan.request.format === 'print') {
      return await new Promise<undefined>((resolve, reject) =>
        page.webContents.print({ silent: false, printBackground: true, pageSize: paper.size }, (ok) =>
          ok ? resolve(undefined) : reject(Error('已取消或打印不可用')),
        ),
      );
    }
    const margin = paper.margin / 25.4;
    return await page.webContents.printToPDF({
      printBackground: true,
      pageSize: paper.size,
      preferCSSPageSize: true,
      margins: { top: margin, bottom: margin, left: margin, right: margin },
      displayHeaderFooter: !!paper.pages,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;text-align:center;color:#777;font-size:9px"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    page.destroy();
  }
}
export async function share(owner: BrowserWindow, v: Vault, r: TransferRequest): Promise<TransferResult> {
  const choose = async (title: string) => {
    const res = await dialog.showOpenDialog(owner, { title, properties: ['openDirectory'] });
    return !res.canceled ? res.filePaths[0] : undefined;
  };
  const cancel = { rows: [], message: '已取消，未写入文件' };
  if (!r.token) {
    plan = undefined;
    const folder = r.format === 'import' ? await choose('选择复制来源，现有笔记库可直接打开') : undefined;
    if (r.format === 'import' && !folder) return cancel;
    const next = await planTransfer(v, r, folder);
    plan = next;
    const { rows, token, html } = next;
    const remains =
      r.format === 'import'
        ? (await fs.readdir(v.root)).filter((x) => x.startsWith('.partial-导入-')).length
        : 0;
    return {
      rows,
      token,
      html,
      message: remains ? '检测到未完成导入目录 ' + remains + ' 个。请单独核对。' : undefined,
    };
  }
  const active = plan;
  if (!active || active.token !== r.token || active.root !== v.root) throw Error('预览已失效，请重新预检');
  plan = undefined;
  const format = active.request.format,
    include = r.include ?? [];
  await verifyPlan(active, include);
  const rows = active.rows;
  if (format === 'plain' || format === 'rich') {
    if (format === 'rich')
      await clipboard.write([new ClipboardItem({ 'text/plain': active.text!, 'text/html': active.html! })]);
    else await clipboard.writeText(active.text!);
    return { rows, message: '已复制选定内容' };
  }
  if (format === 'print') {
    await print(active);
    return { rows, message: '已提交到打印队列' };
  }
  const parent = format === 'import' ? v.root : await choose('选择独立的输出目录，将创建新文件夹');
  if (!parent) return cancel;
  const staged = (await fs.readdir(parent)).filter((x) => x.startsWith('.partial-DotMorn-One-') || x.startsWith('.partial-DotTask-'));
  const result = await deliver(active, include, parent, format === 'pdf' ? await print(active) : undefined);
  if (staged.length)
    result.message = '目标有 ' + staged.length + ' 个未完成目录，本次使用新目录。 ' + (result.message || '');
  return result;
}
