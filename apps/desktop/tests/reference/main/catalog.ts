import type { Catalog, CatalogEntry, LocationRef } from '../../../src/shared/library.ts';
import type { Entry } from '../../../src/shared/contracts.ts';
import { fileReferences } from '../../../src/shared/markdown-knowledge.ts';
import { relativeTarget } from './references.ts';
import { parseCanvas } from '../../../src/shared/workbench.ts';
import { attachmentType } from '../../../src/shared/file-management.ts';
import type { Vault } from './vault.ts';
import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
export function leaves(entries: Entry[]): Entry[] {
  return entries.flatMap((e) => (e.children ? leaves(e.children) : [e]));
}
export async function catalog(vault: Vault, deep: boolean): Promise<Catalog> {
  const all = leaves(await vault.list()),
    uncertain: string[] = [],
    files: CatalogEntry[] = [];
  const fold = (s: string) => s.normalize('NFC').toLowerCase();
  const targets = new Map<string, CatalogEntry>();
  const sets = new Map<string, CatalogEntry[]>();
  for (const e of all) {
    if (e.managed) continue;
    const item: CatalogEntry = { path: e.path, size: 0, modified: 0, refs: [] };
    files.push(item);
    targets.set(fold(e.path), item);
    try {
      const st = await fs.stat(await vault.resolve(e.path));
      item.size = st.size;
      item.modified = st.mtimeMs;
      if (deep) {
        const group = (attachmentType(e.path) ? 'asset' : /\.md$/i.test(e.path) ? 'note' : 'other') + st.size;
        const list = sets.get(group) ?? [];
        list.push(item);
        sets.set(group, list);
      }
    } catch {
      item.issue = '不可读取';
      uncertain.push(e.path);
    }
  }
  if (!deep) return { files, uncertain };
  function link(target: string, ref: LocationRef) {
    const t = targets.get(fold(target));
    if (t) t.refs.push(ref);
    else if (attachmentType(target)) uncertain.push(ref.file);
  }
  for (const e of all) {
    if (!/\.(md|canvas)$/i.test(e.path)) continue;
    try {
      const note = await vault.read(e.path);
      if (!note) throw Error();
      if (/\.canvas$/i.test(e.path)) {
        for (const n of parseCanvas(note.text).nodes) {
          if (n.file) link(n.file, { file: e.path, card: n.id });
          if (n.background) link(n.background, { file: e.path, card: n.id });
          if (n.text && /!\[/.test(n.text)) uncertain.push(e.path);
        }
      } else {
        for (const r of fileReferences(note.text)) {
          const ref = { file: e.path, line: r.line };
          if (r.kind === 'wiki') {
            const target = r.target.split(/[|#]/)[0];
            if (!attachmentType(target)) continue;
            const candidates = files.filter(
              (f) => fold(f.path) === fold(target) || fold(f.path).endsWith('/' + fold(target)),
            );
            if (candidates.length === 1) link(candidates[0].path, ref);
            else uncertain.push(e.path);
          } else {
            const path = relativeTarget(e.path, r.target);
            if (path) link(path.path, ref);
          }
        }
        if (/<img\b|!\[\[|!\[[^\]]*\]\s*\[/i.test(note.text)) uncertain.push(e.path);
      }
    } catch {
      uncertain.push(e.path);
    }
  }
  for (const list of sets.values()) {
    if (list.length < 2) continue;
    const groups = new Map<string, string[]>();
    for (const e of list)
      try {
        const hash = createHash('sha256');
        for await (const chunk of createReadStream(await vault.resolve(e.path))) hash.update(chunk);
        const id = hash.digest('hex');
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id)!.push(e.path);
      } catch {
        e.issue = '内容无法核对';
        uncertain.push(e.path);
      }
    for (const paths of groups.values())
      if (paths.length > 1) for (const file of paths) targets.get(fold(file))!.same = paths;
  }
  return { files, uncertain: [...new Set(uncertain)] };
}
export async function pdfData(vault: Vault, path: string) {
  if (typeof path !== 'string' || !path.toLowerCase().endsWith('.pdf')) throw Error('仅可读取库内 PDF');
  const file = await vault.resolve(path);
  if ((await fs.stat(file)).size > 64 * 1024 * 1024) throw Error('超过 64 MiB，请使用系统阅读器');
  return new Uint8Array(await fs.readFile(file));
}
