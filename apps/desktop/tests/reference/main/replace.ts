import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Vault } from './vault.ts';
import type { History } from './history.ts';
import type { ReplaceRequest, ReplaceResult } from '../../../src/shared/library.ts';
import { isInboxFile } from '../../../src/shared/contracts.ts';
import { isTemplate } from '../../../src/shared/knowledge.ts';
import { replaceBody } from '../../../src/shared/markdown-knowledge.ts';
import { leaves } from './catalog.ts';
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
type Receipt = { id: string; files: { path: string; before: string; after: string }[] };
export async function batchReplace(
  v: Vault,
  h: History,
  userData: string,
  request: ReplaceRequest,
  blocked: string[],
) {
  const result: ReplaceResult = { rows: [], skipped: [], done: [] };
  const record = path.join(userData, 'replace-' + digest(v.root) + '.json');
  if (request.kind === 'last' || request.kind === 'undo') {
    const receipt: Receipt | null = await fs
      .readFile(record, 'utf8')
      .then(JSON.parse)
      .catch((e) => {
        if (e.code === 'ENOENT') return null;
        throw e;
      });
    if (!receipt) return result;
    const check: Record<string, string> = {};
    for (const t of receipt.files) {
      const now = await v.read(t.path);
      if (now?.revision === t.before) continue;
      if (now?.revision !== t.after || blocked.includes(t.path)) result.skipped.push(t.path);
      else check[t.path] = t.after;
    }
    result.history = receipt.id;
    result.done = Object.keys(check);
    if (request.kind === 'undo' && result.done.length) {
      if (result.skipped.length) throw Error('存在后续修改，请从本地历史逐项比较');
      await h.action({ kind: 'restore', id: receipt.id, paths: result.done, check });
      result.done = [];
    }
    return result;
  }
  if (
    !('query' in request) ||
    !request.query.trim() ||
    request.query.length > 256 ||
    request.value.length > 1024 ||
    /[\r\n]/.test(request.query + request.value)
  )
    throw Error('请输入单行文字');
  const apply = request.kind === 'apply',
    selection = new Map(request.selected?.map((s) => [s.path, s.revision]));
  if (apply && (!selection.size || selection.size > 100)) throw Error('请选择 1 至 100 个文件');
  const updates: { path: string; text: string; before: string; after: string }[] = [];
  let bytes = 0;
  for (const entry of leaves(await v.list())) {
    const file = entry.path;
    if (!/\.md$/i.test(file) || (apply && !selection.has(file))) continue;
    if (entry.managed || isTemplate(file) || blocked.includes(file)) {
      result.skipped.push(file);
      continue;
    }
    const note = await v.read(file).catch(() => null);
    if (!note || isInboxFile(file, note.text)) {
      result.skipped.push(file);
      continue;
    }
    if (apply && selection.get(file) !== note.revision) throw Error('预览后已变化，请重新检查 ' + file);
    if (!note.text.includes(request.query)) continue;
    const change = replaceBody(note.text, request.query, request.value);
    if (!change.count) continue;
    const len = Buffer.byteLength(change.content);
    if (len > 4194304 || !((await fs.stat(await v.resolve(file))).mode & 0o222)) {
      result.skipped.push(file);
      continue;
    }
    bytes += len + change.preview.join('').length;
    if (bytes > 64 * 1024 * 1024) throw Error('预览过大，请使用更具体的搜索词');
    result.rows.push({ path: file, count: change.count, revision: note.revision, preview: change.preview });
    if (apply)
      updates.push({
        path: file,
        text: change.content,
        before: note.revision,
        after: digest(change.content),
      });
  }
  if (!apply) return result;
  if (selection.size !== updates.length) throw Error('选择中含无法处理或已变化的文件，未开始写入');
  const snapshot = await h.capture(
    '全库替换前',
    updates.map((x) => x.path),
  );
  if (updates.some((t, i) => t.before !== snapshot.files[i]?.hash)) throw Error('快照校验失败，已取消');
  result.history = snapshot.id;
  const tmp = record + '.' + randomUUID();
  await fs.writeFile(
    tmp,
    JSON.stringify({ id: snapshot.id, files: updates.map(({ text, ...entry }) => entry) }),
    { flag: 'wx', flush: true },
  );
  await fs.rename(tmp, record);
  for (const t of updates)
    try {
      if (!(await v.save(t.path, t.text, t.before)).ok) throw Error('外部变更');
      result.done.push(t.path);
    } catch (e) {
      result.reason = t.path + ' · ' + (e as Error).message;
      break;
    }
  return result;
}
