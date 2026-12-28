import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { BrokenLinkFix, BrokenLinkFixResult, BrokenLinkItem, BrokenLinkScan, Entry, Note } from '../../../src/shared/contracts.ts';
import { under, type MovePreview } from '../../../src/shared/file-management.ts';
import { isTemplate, noteTitle, wikiResolver } from '../../../src/shared/knowledge.ts';
import { fileReferences } from '../../../src/shared/markdown-knowledge.ts';
import { parseCanvas } from '../../../src/shared/workbench.ts';
import type { Vault } from './vault.ts';

type Rewrite = { path: string; note: Note; text: string; count: number };

export function movedPath(relative: string, from: string, to: string) {
  return under(relative, from) ? to + relative.slice(from.length) : relative;
}

function documents(entries: Entry[]): string[] {
  return entries.flatMap((entry) => entry.children ? documents(entry.children) : [entry.path]);
}

export function relativeTarget(note: string, href: string) {
  if (!href || /^[/#?]|^[a-z][a-z\d+.-]*:/iu.test(href)) return null;
  try {
    const index = href.search(/[?#]/u);
    const locator = index < 0 ? href : href.slice(0, index);
    const decoded = decodeURIComponent(locator);
    if (decoded.startsWith('/') || /[:\\\x00-\x1f]/u.test(decoded)) return null;
    const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(note), decoded));
    if (normalized === '..' || normalized.startsWith('../')) return null;
    return { path: normalized, suffix: index < 0 ? '' : href.slice(index) };
  } catch {
    return null;
  }
}

export function relativeLink(note: string, to: string) {
  return path.posix.relative(path.posix.dirname(note), to).split('/')
    .map((part) => encodeURIComponent(part).replace(/[!'()*]/gu, (char) => '%' + char.charCodeAt(0).toString(16)))
    .join('/');
}

async function resolveFile(vault: Vault, relative: string) {
  try {
    const actual = await fs.realpath(await vault.resolve(relative));
    if (!(await fs.stat(actual)).isFile()) return null;
    return path.relative(vault.root, actual).split(path.sep).join('/');
  } catch {
    return null;
  }
}

export async function planReferences(vault: Vault, from: string, to: string) {
  const all = documents(await vault.list()).filter((file) => /\.(md|canvas)$/iu.test(file));
  const choices = all.filter((file) => /\.md$/iu.test(file) && !isTemplate(file));
  const lookup = (paths: string[]) => wikiResolver(paths.filter((file) => !isTemplate(file)).map((file) => ({
    path: file, title: noteTitle(file),
  })));
  const before = lookup(choices);
  const after = lookup(all.filter((file) => /\.md$/iu.test(file)).map((file) => movedPath(file, from, to)));
  const revisions: Array<[string, string | null]> = [];
  const rewrites: Rewrite[] = [];
  const warnings: MovePreview['warnings'] = [];
  const resolved = new Map<string, Promise<string | null>>();

  function target(file: string) {
    if (!resolved.has(file)) resolved.set(file, resolveFile(vault, file));
    return resolved.get(file)!;
  }

  for (const file of all) {
    let note: Note | null = null;
    try { note = await vault.read(file); } catch { /* Report unreadable source in preview. */ }
    revisions.push([file, note?.revision ?? null]);
    if (!note) {
      warnings.push({ path: file, message: '无法读取该文件，未检查引用。' });
      continue;
    }
    const renamed = movedPath(file, from, to);
    let text = note.text;
    let count = 0;
    if (/\.canvas$/iu.test(file)) {
      try {
        const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
        const canvas = parseCanvas(text.slice(bom.length));
        for (const node of canvas.nodes) {
          if (node.type !== 'file' || !node.file) continue;
          const original = await target(node.file);
          if (!original) {
            warnings.push({ path: file, message: '找不到白板卡片指向的文件：' + node.file });
            continue;
          }
          const next = movedPath(original, from, to);
          if (next !== original) { node.file = next; count++; }
        }
        if (count) text = bom + JSON.stringify(canvas, null, 2) + '\n';
      } catch {
        warnings.push({ path: file, message: '无法解析该白板，未检查卡片引用。' });
      }
    } else {
      const changes: Array<{ from: number; to: number; value: string }> = [];
      for (const reference of fileReferences(text)) {
        const warn = (message: string) => warnings.push({ path: file, line: reference.line, message });
        let value: string;
        if (reference.kind === 'wiki') {
          const anchor = reference.target.indexOf('#');
          const name = anchor < 0 ? reference.target : reference.target.slice(0, anchor);
          if (!name) continue;
          const matches = before(name);
          if (matches.length !== 1) {
            warn((matches.length ? '存在同名目标：' : '找不到 Wiki 链接目标：') + reference.target);
            continue;
          }
          const next = movedPath(matches[0].path, from, to);
          const existing = after(name);
          if (existing.length === 1 && existing[0].path === next) continue;
          const label = next.includes('/') ? noteTitlePath(next) : './' + noteTitlePath(next);
          const explicit = after(label);
          if (explicit.length !== 1 || explicit[0].path !== next || /[[\]|#]/u.test(label)) {
            warn('无法生成唯一的 Wiki 链接：' + reference.target);
            continue;
          }
          value = label + (anchor < 0 ? '' : reference.target.slice(anchor));
        } else {
          const candidate = relativeTarget(file, reference.target);
          if (!candidate) {
            if (reference.target && !/^[/#?]|^[a-z][a-z\d+.-]*:/iu.test(reference.target)) {
              warn('无法解析相对链接：' + reference.target);
            }
            continue;
          }
          const original = await target(candidate.path);
          if (!original) {
            warn('找不到相对链接目标：' + reference.target);
            continue;
          }
          const next = movedPath(original, from, to);
          if (next === original && path.posix.dirname(renamed) === path.posix.dirname(file)) continue;
          const url = relativeLink(renamed, next);
          if (relativeTarget(renamed, reference.target)?.path === next) continue;
          if (!reference.supported) {
            warn('保留原写法，请手动检查：' + reference.target);
            continue;
          }
          value = url + candidate.suffix;
        }
        changes.push({ ...reference, value });
      }
      // 逆序应用，前方的原文位置不会因字符串长度变化而失效。
      for (const change of changes.sort((a, b) => b.from - a.from)) {
        text = text.slice(0, change.from) + change.value + text.slice(change.to);
      }
      count = changes.length;
    }
    if (count) rewrites.push({ path: file, note, text, count });
  }
  const fingerprint = createHash('sha256').update(JSON.stringify([
    revisions, warnings, rewrites.map(({ path, text }) => [path, text]),
  ])).digest('hex');
  return { fingerprint, rewrites, warnings };
}

function noteTitlePath(file: string) {
  return file.replace(/\.md$/iu, '');
}

function candidateTargets(raw: string, allFiles: string[], markdownOnly: boolean): string[] {
  const clean = raw.split(/[?#]/u)[0].trim().replace(/^\.\//u, '');
  const baseName = path.posix.basename(clean).replace(/\.md$/iu, '').toLowerCase();
  const ext = path.posix.extname(clean).toLowerCase();
  const pool = markdownOnly ? allFiles.filter((file) => /\.md$/iu.test(file) && !isTemplate(file)) : allFiles;
  const scored: Array<{ file: string; score: number }> = [];
  for (const file of pool) {
    const fileBase = path.posix.basename(file).replace(/\.md$/iu, '').toLowerCase();
    const fileExt = path.posix.extname(file).toLowerCase();
    if (!markdownOnly && ext && fileExt !== ext) continue;
    if (fileBase === baseName) scored.push({ file, score: 0 });
    else if (fileBase.includes(baseName) || (baseName.length >= 2 && baseName.includes(fileBase))) {
      scored.push({ file, score: 1 });
    }
  }
  return scored
    .sort((a, b) => a.score - b.score || a.file.localeCompare(b.file, 'zh-CN'))
    .slice(0, 6)
    .map((item) => item.file);
}

type InternalBroken = BrokenLinkItem & {
  from?: number;
  to?: number;
  suffix?: string;
  canvasNodeIndex?: number;
};

async function collectBrokenLinks(vault: Vault) {
  const allEntries = documents(await vault.list());
  const existingSet = new Set(allEntries.map((file) => file.toLowerCase()));
  const docs = allEntries.filter((file) => /\.(md|canvas)$/iu.test(file));
  const choices = allEntries.filter((file) => /\.md$/iu.test(file) && !isTemplate(file));
  const resolveWiki = wikiResolver(choices.map((file) => ({ path: file, title: noteTitle(file) })));
  const resolved = new Map<string, Promise<string | null>>();
  const target = (file: string) => {
    if (!resolved.has(file)) resolved.set(file, resolveFile(vault, file));
    return resolved.get(file)!;
  };

  const revisions: Array<[string, string | null]> = [];
  const notes = new Map<string, Note>();
  const items: InternalBroken[] = [];

  for (const file of docs) {
    let note: Note | null = null;
    try { note = await vault.read(file); } catch { /* skip unreadable */ }
    revisions.push([file, note?.revision ?? null]);
    if (!note) continue;
    notes.set(file, note);
    if (/\.canvas$/iu.test(file)) {
      try {
        const bom = note.text.startsWith('\uFEFF') ? '\uFEFF' : '';
        const canvas = parseCanvas(note.text.slice(bom.length));
        for (let idx = 0; idx < canvas.nodes.length; idx++) {
          const node = canvas.nodes[idx];
          if (node.type !== 'file' || !node.file) continue;
          const actual = await target(node.file);
          if (!actual) {
            items.push({
              id: `canvas:${file}:${idx}:${node.file}`,
              path: file,
              kind: 'canvas',
              rawTarget: node.file,
              reason: '找不到白板卡片指向的文件',
              candidates: candidateTargets(node.file, allEntries, false),
              canvasNodeIndex: idx,
            });
          }
        }
      } catch {
        // 忽略损坏白板
      }
      continue;
    }

    for (const reference of fileReferences(note.text)) {
      if (reference.kind === 'wiki') {
        const anchor = reference.target.indexOf('#');
        const name = anchor < 0 ? reference.target : reference.target.slice(0, anchor);
        if (!name || /\.base$/iu.test(name)) continue;
        const matches = resolveWiki(name);
        if (matches.length === 1) continue;
        items.push({
          id: `wiki:${file}:${reference.from}:${reference.target}`,
          path: file,
          line: reference.line,
          kind: 'wiki',
          rawTarget: reference.target,
          reason: matches.length > 1 ? '存在多个同名笔记，链接不唯一' : '找不到 Wiki 链接目标',
          candidates: matches.length > 1
            ? matches.map((m) => m.path)
            : candidateTargets(name, allEntries, true),
          from: reference.from,
          to: reference.to,
          suffix: anchor < 0 ? '' : reference.target.slice(anchor),
        });
      } else {
        const candidate = relativeTarget(file, reference.target);
        if (!candidate) continue;
        if (!existingSet.has(candidate.path.toLowerCase()) && !(await target(candidate.path))) {
          items.push({
            id: `rel:${file}:${reference.from}:${reference.target}`,
            path: file,
            line: reference.line,
            kind: 'relative',
            rawTarget: reference.target,
            reason: reference.supported ? '找不到相对链接或图片目标' : '找不到目标（原写法需手动核对）',
            candidates: reference.supported ? candidateTargets(candidate.path, allEntries, false) : [],
            from: reference.from,
            to: reference.to,
            suffix: candidate.suffix,
          });
        }
      }
    }
  }

  const fingerprint = createHash('sha256')
    .update(JSON.stringify([revisions, items.map(({ id, rawTarget }) => [id, rawTarget])]))
    .digest('hex');
  return { fingerprint, items, notes, allEntries, resolveWiki };
}

export async function scanBrokenLinks(vault: Vault): Promise<BrokenLinkScan> {
  const { fingerprint, items } = await collectBrokenLinks(vault);
  return {
    root: vault.root,
    fingerprint,
    items: items.map(({ id, path: file, line, kind, rawTarget, reason, candidates }) => ({
      id, path: file, ...(line !== undefined ? { line } : {}), kind, rawTarget, reason, candidates,
    })),
  };
}

export async function fixBrokenLinks(vault: Vault, fingerprint: string, fixes: BrokenLinkFix[]): Promise<BrokenLinkFixResult & { savedNotes: Array<{ path: string; note: Note }> }> {
  if (!Array.isArray(fixes) || !fixes.length || fixes.length > 500) {
    throw new Error('请选择需要修复的断链。');
  }
  const snapshot = await collectBrokenLinks(vault);
  if (snapshot.fingerprint !== fingerprint) {
    return { ok: false, fixed: 0, skipped: fixes.length, affected: [], conflicts: [], savedNotes: [] };
  }
  const validTargets = new Set(snapshot.allEntries);
  const byId = new Map(snapshot.items.map((item) => [item.id, item]));
  const grouped = new Map<string, Array<{ item: InternalBroken; target: string }>>();
  let skipped = 0;

  for (const fix of fixes) {
    const item = byId.get(fix.id);
    if (!item || typeof fix.target !== 'string' || !validTargets.has(fix.target)) {
      skipped++;
      continue;
    }
    const list = grouped.get(item.path) ?? [];
    list.push({ item, target: fix.target });
    grouped.set(item.path, list);
  }

  let fixed = 0;
  const affected: string[] = [];
  const conflicts: string[] = [];
  const savedNotes: Array<{ path: string; note: Note }> = [];

  if(grouped.size)await vault.snapshot?.('引用修复',[...grouped.keys()]);
  for (const [file, actions] of grouped) {
    const note = snapshot.notes.get(file);
    if (!note) { skipped += actions.length; continue; }
    let nextText = note.text;
    let fileFixed = 0;

    if (/\.canvas$/iu.test(file)) {
      const bom = nextText.startsWith('\uFEFF') ? '\uFEFF' : '';
      const canvas = parseCanvas(nextText.slice(bom.length));
      for (const { item, target } of actions) {
        const node = item.canvasNodeIndex !== undefined ? canvas.nodes[item.canvasNodeIndex] : undefined;
        if (node && node.type === 'file') {
          node.file = target;
          fileFixed++;
        } else skipped++;
      }
      if (fileFixed) nextText = bom + JSON.stringify(canvas, null, 2) + '\n';
    } else {
      const edits: Array<{ from: number; to: number; value: string }> = [];
      for (const { item, target } of actions) {
        if (item.from === undefined || item.to === undefined) { skipped++; continue; }
        if (item.kind === 'wiki') {
          if (!/\.md$/iu.test(target) || isTemplate(target)) { skipped++; continue; }
          const shortTitle = noteTitle(target);
          const unique = snapshot.resolveWiki(shortTitle).length === 1;
          const label = unique ? shortTitle : (target.includes('/') ? noteTitlePath(target) : './' + noteTitlePath(target));
          edits.push({ from: item.from, to: item.to, value: label + (item.suffix ?? '') });
          fileFixed++;
        } else {
          const url = relativeLink(file, target);
          edits.push({ from: item.from, to: item.to, value: url + (item.suffix ?? '') });
          fileFixed++;
        }
      }
      for (const edit of edits.sort((a, b) => b.from - a.from)) {
        nextText = nextText.slice(0, edit.from) + edit.value + nextText.slice(edit.to);
      }
    }

    if (!fileFixed) continue;
    const saved = await vault.save(file, nextText, note.revision);
    if (saved.ok) {
      fixed += fileFixed;
      affected.push(file);
      savedNotes.push({ path: file, note: saved.note });
    } else {
      conflicts.push(file);
    }
  }

  return { ok: conflicts.length === 0, fixed, skipped, affected, conflicts, savedNotes };
}
