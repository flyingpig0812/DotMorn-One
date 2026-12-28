import {digestFile} from './attachment-import.ts';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import type { Vault } from './vault.ts';
import { attachmentType, under } from '../../../src/shared/file-management.ts';
import { isInboxPath } from '../../../src/shared/contracts.ts';
import type { TransferRow, TransferRequest, TransferResult } from '../../../src/shared/transfer.ts';
import { fileReferences } from '../../../src/shared/markdown-knowledge.ts';
import { relativeTarget, relativeLink } from './references.ts';
import { printPage } from './print-page.ts';
import { leaves } from './catalog.ts';

export type Plan = {
  base: string;
  request: TransferRequest;
  rows: TransferRow[];
  token: string;
  root: string;
  html?: string;
  text?: string;
};
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const textFile = (p: string) => /\.(md|canvas|base|csv|json|txt)$/i.test(p);
const safe = (p: string) =>
  p.length < 400 &&
  p
    .split('/')
    .every(
      (part) => part && !/^[.]|[. ]$|[<>:"\\|?*\x00-\x1f]|^(?:con|nul|aux|prn|com\d|lpt\d)(\.|$)/i.test(part),
    );
const key = (p: string) => p.normalize('NFC').toLowerCase();
const disjoint = (a: string, b: string) =>
  [path.relative(a, b), path.relative(b, a)].every(
    (p) => path.isAbsolute(p) || p === '..' || p.startsWith('..' + path.sep),
  );
async function checkedAsset(base:string,p:string){
  if(!safe(p)||!attachmentType(p))throw Error('路径无效');
  const full=path.resolve(base,p),st=await fs.lstat(full);
  if(!st.isFile()||st.size>1024**3||path.relative(full,await fs.realpath(full)))throw Error('附件无效或超过 1 GiB');
  return {full,size:st.size,hash:await digestFile(full)};
}
async function raw(base: string, file: string) {
  if (!safe(file)) throw Error('路径无效');
  const full = path.resolve(base, file);
  if (path.relative(full, await fs.realpath(full)) !== '' || (await fs.lstat(full)).isSymbolicLink())
    throw Error('路径已变化');
  const st = await fs.stat(full);
  if (!st.isFile() || st.size > (textFile(file) ? 4 : 24) * 1024 ** 2) throw Error('文件过大或不可读取');
  return fs.readFile(full);
}
function privacy(source: string) {
  const notices: string[] = [];
  source.split(/\r?\n/).forEach((line, i) => {
    if (notices.length > 40) return;
    if (
      /(?:password|secret|api[-_ ]?key|token|密码|密钥|authorization)\s*[:=：]|BEGIN .*PRIVATE KEY/i.test(
        line,
      )
    )
      notices.push('第 ' + (i + 1) + ' 行疑似私密字段');
    if (/file:\/\/|[a-z]:[\\/]|\/(Users|home)\//i.test(line)) notices.push('第 ' + (i + 1) + ' 行含本机路径');
  });
  return notices;
}
async function importPaths(dir: string) {
  const items: string[] = [];
  async function scan(folder: string, depth: number) {
    if (depth > 32) throw Error('目录过深');
    for (const ent of await fs.readdir(path.join(dir, folder), { withFileTypes: true })) {
      if (items.length >= 10000) throw Error('请分批导入，每次不超过 10000 项');
      const p = folder + ent.name;
      if (ent.isDirectory() && !ent.isSymbolicLink() && safe(p) && !/^node_modules$/i.test(ent.name))
        await scan(p + '/', depth + 1);
      else items.push(p);
    }
  }
  await scan('', 0);
  return items;
}
export async function planTransfer(v: Vault, request: TransferRequest, folder?: string): Promise<Plan> {
  const { format, scope, selection, paper } = request,
    copy = format === 'import',
    bundle = format === 'markdown';
  if (
    !['markdown', 'import', 'html', 'print', 'plain', 'rich', 'pdf'].includes(format) ||
    !['A4', 'Letter'].includes(paper.size) ||
    !Number.isInteger(paper.margin) ||
    paper.margin < 8 ||
    paper.margin > 35
  )
    throw Error('格式或页边距无效');
  if (
    selection !== undefined &&
    (typeof selection !== 'string' || selection.length > 4194304 || copy || bundle)
  )
    throw Error('选区无效');
  const base = copy ? await fs.realpath(folder!) : v.root;
  if (copy && !disjoint(v.root, base)) throw Error('源目录与笔记库不能重叠');
  const files = leaves(await v.list())
    .filter((e) => !e.managed)
    .map((e) => e.path);
  const candidates = copy
    ? await importPaths(base)
    : files.filter((p) =>
        bundle ? (!scope || under(p, scope)) && !attachmentType(p) : p === scope && /\.md$/i.test(p),
      );
  const names = new Set(copy ? await fs.readdir(v.root).then((a) => a.map(key)) : []);
  const seen = new Set<string>(),
    entries = new Set(files),
    queue = new Set(candidates),
    rows: TransferRow[] = [];
  const images = new Map<string, string>();
  let total = 0,
    text: string | undefined;
  for (const p of queue) {
    const row: TransferRow = { path: p, size: 0, warnings: [], attachment: !!attachmentType(p), hash: '' };
    rows.push(row);
    if (
      !safe(p) ||
      isInboxPath(p) ||
      /(^|\/)(?:node_modules|回收站|\.git|\.obsidian|\.mynode)(\/|$)/i.test(p)
    ) {
      row.skip = '隐藏、托管或保留路径';
      continue;
    }
    if (!row.attachment && !/\.(md|canvas|base)$/i.test(p)) {
      row.skip = '不支持的格式';
      continue;
    }
    if (seen.has(key(p))) {
      row.skip = '重名';
      continue;
    }
    seen.add(key(p));
    if (names.has(key(p.split('/')[0]))) row.warnings.push('库内同名，将放入新目录');
    if(row.attachment&&/\.svg$/i.test(p)&&!bundle&&!copy){row.skip='单页导出不嵌入 SVG';continue}
    if(row.attachment&&(bundle||copy)&&(!textFile(p)||((await fs.lstat(path.resolve(base,p)).catch(()=>null))?.size??0)>4*1024**2)){
      try{const meta=await checkedAsset(base,p);row.hash=meta.hash;row.size=meta.size;if(textFile(p))row.warnings.push('大文本未扫描敏感内容，请自行检查')}
      catch{row.skip='附件超出 1 GiB、链接或不可读'}
      continue;
    }
    let data: Buffer;
    try {
      data = await raw(base, p);
    } catch {
      row.skip = '软链接、不可读或超限（文本 4 MiB，附件 24 MiB）';
      continue;
    }
    row.hash = hash(data);
    row.size = data.length;
    if ((total += data.length) > 256 * 1024 ** 2) throw Error('请缩小范围，本次预检最多 256 MiB');
    if (textFile(p)) {
      let content: string;
      try {
        content = new TextDecoder('utf-8', { fatal: true }).decode(data);
        if (content.includes('\0')) throw Error();
      } catch {
        row.skip = '非 UTF-8 文本';
        continue;
      }
      if (!copy && !bundle) content = selection ?? content;
      row.warnings.push(...privacy(content));
      if (!copy && /\.md$/i.test(p)) {
        if (!bundle) text = content;
        for (const ref of fileReferences(content)) {
          const target =
            ref.kind === 'relative' ? relativeTarget(p, ref.target)?.path : ref.target.split('#')[0];
          if (target && attachmentType(target) && entries.has(target)) {
            if (
              bundle ||
              (!['plain'].includes(format) && ref.kind === 'relative' && attachmentType(target) === 'image')
            )
              queue.add(target);
            else row.warnings.push('第 ' + ref.line + ' 行附件未嵌入');
          } else if (ref.target && !ref.target.startsWith('#') && (!target || !queue.has(target)))
            row.warnings.push('第 ' + ref.line + ' 行外部、未选或未解析链接');
        }
      }
    }
    if (!copy && !bundle && row.attachment) {
      const ext = p.split('.').pop()!.toLowerCase().replace(/^jpg$/, 'jpeg');
      if (total > 20 * 1024 ** 2) row.skip = '超出单页内嵌上限';
      else images.set(p, 'data:image/' + ext + ';base64,' + data.toString('base64'));
    }
  }
  if (!copy && !bundle && text === undefined) throw Error('请选择可读取的 Markdown 笔记');
  const html = text !== undefined && format !== 'plain' ? printPage(scope, text, images, paper) : undefined;
  return { base, rows, root: v.root, token: randomUUID(), request, html, text };
}
export async function verifyPlan(plan: Plan, include: string[]) {
  const items = plan.rows.filter((r) => !r.skip && include.includes(r.path));
  if (!items.length || include.length !== items.length) throw Error('请重新选择有效文件并预检');
  if (plan.text !== undefined && plan.rows.some((r) => !r.skip && !include.includes(r.path)))
    throw Error('页面资源已变更，请重新预览');
  for (const item of items)
    if ((item.attachment?(await checkedAsset(plan.base,item.path)).hash:hash(await raw(plan.base, item.path))) !== item.hash)
      throw Error('预览后文件变化，请重试 · ' + item.path);
  return items;
}
function rewrite(file: string, data: Buffer, selected: Set<string>) {
  let text = data.toString('utf8');
  for (const ref of fileReferences(text)
    .reverse()
    .sort((a, b) => b.from - a.from)) {
    const t = ref.kind === 'relative' && ref.supported ? relativeTarget(file, ref.target) : null;
    if (t && selected.has(t.path))
      text = text.slice(0, ref.from) + relativeLink(file, t.path) + t.suffix + text.slice(ref.to);
  }
  return Buffer.from(text);
}
export async function deliver(
  plan: Plan,
  include: string[],
  parent: string,
  printed?: Buffer,
): Promise<TransferResult> {
  const items = await verifyPlan(plan, include),
    chosen = new Set(include);
  const { format, scope } = plan.request,
    copy = format === 'import';
  parent = await fs.realpath(parent);
  if (copy ? parent !== plan.root : !disjoint(plan.root, parent))
    throw Error('请在笔记库之外选择单独的输出目录');
  const id = Date.now() + '-' + randomUUID().slice(0, 8);
  const name = (copy ? '导入-' : 'DotMorn-One-') + id,
    tmp = path.join(parent, '.partial-' + name);
  await fs.mkdir(tmp);
  const ok: string[] = [],
    failed: string[] = [],
    warnings: string[] = [];
  const rows = plan.rows;
  let doing = '清单';
  try {
    for (const row of items) {
      doing = row.path;
      if(row.attachment&&(copy||format==='markdown')){
        const src=await checkedAsset(plan.base,row.path),dest=path.join(tmp,row.path);
        if(src.hash!==row.hash)throw Error('附件已变化');
        await fs.mkdir(path.dirname(dest),{recursive:true});
        await fs.copyFile(src.full,dest,1);
        if(await digestFile(dest)!==row.hash)throw Error('附件核对失败');
        ok.push(row.path);continue;
      }
      let file = row.path,
        data: Buffer = await raw(plan.base, file);
      if (hash(data) !== row.hash) throw Error('预览后源文件变化');
      if (format === 'markdown' && /\.md$/i.test(file)) {
        for (const ref of fileReferences(data.toString('utf8'))) {
          const t = relativeTarget(file, ref.target);
          if (t && attachmentType(t.path) && !chosen.has(t.path))
            warnings.push(file + ' 第 ' + ref.line + ' 行附件未包含');
        }
        data = rewrite(file, data, chosen);
      } else if (!copy && format !== 'markdown') {
        if (file !== scope) continue;
        file = path.basename(scope, '.md') + '.' + format;
        if (format === 'pdf' && !printed) throw Error('未生成 PDF');
        data = printed ?? Buffer.from(plan.html!);
      }
      const dest = path.join(tmp, file);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, data, { flag: 'wx', flush: true });
      if (hash(await fs.readFile(dest)) !== hash(data)) throw Error('写后核对失败');
      ok.push(file);
    }
    doing = '清单及目录';
    if (!copy)
      await fs.writeFile(path.join(tmp, 'DotMorn-One-manifest.txt'), [...ok, ...warnings].join('\n'), {
        flag: 'wx',
      });
    await fs.rename(tmp, path.join(parent, name));
  } catch (e) {
    failed.push(doing + ' · 写入中断，请检查空间、权限和源文件后重新预检。');
    return { rows, name: '.partial-' + name, ok, failed };
  }
  return { rows, name, ok, failed, message: warnings.join(' · ') };
}
