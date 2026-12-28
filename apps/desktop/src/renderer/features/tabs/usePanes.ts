import type { Side } from './PaneButtons.tsx';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useRef, useState } from 'react';
import type { EditorView } from 'codemirror';
import type { Note, Workspace } from '../../../shared/contracts.ts';
import { sideWidths, type SideWidths } from '../../../shared/workspace-view.ts';
import type { EditorMode } from '../../../shared/workbench.ts';
import type { AutoSave } from '../editor/auto-save.ts';
import type { DraftKey } from '../../../shared/drafts.ts';
import { useLineJump } from '../workspace/navigation.ts';
import { readLocal, writeLocal } from '../../lib/local.ts';
import { under } from '../../../shared/file-management.ts';
import { saveReason } from '../../../shared/drafts.ts';

export const api = hostPlatform.desktop;
type Page = {
  recovered?: DraftKey;
  manualOnly?: boolean;
  selection?: { anchor: number; head: number };
  path: string;
  baseline: Note;
  text: string;
  error?: string;
  conflict?: boolean;
  saving?: boolean;
  key: string;
  pinned?: boolean;
  mode?: EditorMode;
};
export const pageStatus = (p: Page) =>
  p.conflict
    ? '检测到外部变更'
    : p.saving
      ? '正在保存…'
      : p.error
        ? '保存失败'
        : dirty(p)
          ? '未保存'
          : '已保存到本地';
export type Group = { side: Side; id: string; win?: Window; pages: Page[]; active: string };
type Layout = { groups: Group[]; reverse: boolean; ratio: number; root: string; widths: SideWidths };
export type SavedPanes = Omit<Layout, 'groups' | 'widths'> & {
  widths?: SideWidths;
  groups: { paths: string[]; active: string; side: Side; pins?: string[]; modes?: Record<string, EditorMode> }[];
};
export function savedPanes(root: string): SavedPanes {
  return readLocal<SavedPanes>('panes:' + root, { groups: [], root, reverse: false, ratio: 50 });
}
function snapshot(layout: Layout): SavedPanes {
  return {
    ...layout,
    groups: layout.groups.map(({ side, pages, active }) => ({
      side,
      active,
      paths: pages.map((p) => p.path),
      pins: pages.filter((p) => p.pinned).map((p) => p.path),
      modes: Object.fromEntries(pages.map((p) => [p.path, p.mode ?? '即时预览'])),
    })),
  };
}
export const dirty = (p: Page) => p.text !== p.baseline.text;
export const base = (path: string) => /\.base$/i.test(path);
export const fresh = (path: string, n: Note): Page => ({
  recovered: undefined,
  manualOnly: false,
  selection: undefined,
  path,
  baseline: n,
  text: n.text,
  error: undefined,
  conflict: false,
  saving: false,
  key: crypto.randomUUID(),
});
export async function read(path: string) {
  return base(path) ? { text: '', revision: '' } : api.read(path);
}
function syncStyle(win: Window) {
  if (win.closed) return;
  const d = win.document.documentElement;
  d.setAttribute('data-theme', document.documentElement.getAttribute('data-theme') ?? 'dark');
  for (const attr of ['data-mode', 'data-density', 'data-width'])
    d.setAttribute(attr, document.documentElement.getAttribute(attr) ?? '');
  const syntax = win.document.getElementById('dt-syntax');
  if (syntax) syntax.textContent = document.getElementById('dt-syntax')?.textContent ?? '';
  d.style.cssText = document.documentElement.style.cssText;
}
async function makeGroup(root: string, side: Side, pages: Page[], active: string) {
  if (side !== 'window') return { id: 'split', side, pages, active };
  const id = await api.reservePane(root);
  const win = window.open('about:blank', id, 'width=920,height=720');
  if (!win) {
    await api.dropPane(id);
    throw Error('窗口无法打开');
  }
  try {
    const doc = win.document;
    document.querySelectorAll('link[rel=stylesheet],style').forEach((node) => {
      const copy = node.cloneNode(true) as HTMLElement;
      if (node instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = node.href;
      doc.head.append(copy);
    });
    syncStyle(win);
    doc.title = active + ' · DotMorn One';
    return { id, side, pages, active, win };
  } catch (error) {
    await api.dropPane(id);
    throw error;
  }
}

// 所有视图共享一个写入协调器，子窗口无权直接调用磁盘接口。
export function usePanes(notify: (s: string) => void, auto: AutoSave) {
  const [layout, render] = useState<Layout>({ groups: [], reverse: false, ratio: 50, root: '', widths: {} });
  const current = useRef(layout),
    focused = useRef(''),
    editors = useRef(new Map<string, EditorView>());
  const [focusId, display] = useState('');
  const jump = useLineJump();
  function focus(id = '') {
    if (focused.current !== id) jump.cancel();
    focused.current = id;
    display(id);
  }
  function set(change: Partial<Layout>, remember = true) {
    const next = { ...current.current, ...change };
    current.current = next;
    render(next);
    if (next.root && remember) writeLocal('panes:' + next.root, snapshot(next));
  }
  const owner = (path: string) => current.current.groups.find((g) => g.pages.some((p) => p.path === path));
  function locate(path: string, line?: number, expectedRevision?: string) {
    const g = owner(path);
    if (!g) return false;
    const page = g.pages.find((p) => p.path === path)!;
    jump.cancel();
    const changed = expectedRevision !== undefined && page.baseline.revision !== expectedRevision;
    const pages =
      line && !changed && page.mode === '阅读'
        ? g.pages.map((p) => (p === page ? { ...p, mode: '即时预览' as const } : p))
        : g.pages;
    set({ groups: current.current.groups.map((h) => (h === g ? { ...g, pages, active: path } : h)) });
    g.win?.focus();
    focus(g.id);
    if (changed) notify('来源笔记已变化，请重新搜索。');
    else if (line) jump.request(current.current.root, g.id, page.key, path, line);
    return true;
  }
  function update(p: Page, patch: Partial<Page>, remember = false) {
    set(
      {
        groups: current.current.groups.map((g) => ({
          ...g,
          pages: g.pages.map((item) =>
            item.key === p.key && item.path === p.path ? { ...item, ...patch } : item,
          ),
        })),
      },
      remember,
    );
  }
  function mapPaths(fn: (path: string) => string | null) {
    set({
      groups: current.current.groups.flatMap((g) => {
        const pages = g.pages.flatMap((p) => {
          const path = fn(p.path);
          return path ? [{ ...p, path }] : [];
        });
        if (!pages.length) {
          if (focused.current === g.id) focus();
          return [];
        }
        const active = fn(g.active);
        return [{ ...g, pages, active: active || pages[0].path }];
      }),
    });
  }
  async function restore(ws: Workspace, stored: SavedPanes) {
    focus();
    const root = ws.root;
    const paths = new Set<string>(),
      groups: Group[] = [];
    function walk(entries: Workspace['entries']) {
      entries.forEach((n) => (n.children ? walk(n.children) : !n.managed && paths.add(n.path)));
    }
    walk(ws.entries);
    if (ws.jobId && !ws.entries.length)
      for (const group of stored.groups ?? []) {
        if (Array.isArray(group?.paths))
          for (const p of group.paths) if (typeof p === 'string' && /\.md$/i.test(p)) paths.add(p);
      }
    for (const g of Array.isArray(stored.groups) ? stored.groups : []) {
      if (!g || !Array.isArray(g.paths) || !['window', 'right', 'bottom'].includes(g.side)) continue;
      try {
        const pages: Page[] = [];
        for (const path of g.paths)
          if (paths.delete(path)) {
            const note = await read(path).catch(() => null);
            if (note) {
              const mode = g.modes?.[path];
              pages.push({
                ...fresh(path, note),
                pinned: Array.isArray(g.pins) && g.pins.includes(path),
                mode: mode && ['即时预览', '源码', '分栏', '阅读'].includes(mode) ? mode : '即时预览',
              });
            }
          }
        if (pages.length)
          groups.push(
            await makeGroup(root, g.side, pages, pages.find((p) => p.path === g.active)?.path ?? pages[0].path),
          );
      } catch {
        notify('部分窗口未能恢复，请从文件树重新打开。');
      }
    }
    set({
      root,
      groups,
      widths: sideWidths(stored.widths),
      reverse: stored.reverse === true,
      ratio: Number.isFinite(stored.ratio) ? Math.max(22, Math.min(78, stored.ratio)) : 50,
    });
  }
  async function add(root: string, path: string, side: Side, index?: number) {
    const previous = owner(path);
    if (previous?.win || (previous && side !== 'window')) {
      if (!previous.win && side !== 'window' && side !== previous.side) {
        set({ groups: current.current.groups.map((g) => (g === previous ? { ...g, side } : g)) });
      }
      locate(path);
      return;
    }
    const note = await read(path);
    if (!note) throw Error('文件已移动或删除');
    const old = previous?.pages.find((p) => p.path === path);
    const page = { ...fresh(path, note), pinned: old?.pinned, mode: old?.mode };
    const split = side !== 'window' && current.current.groups.find((g) => !g.win);
    // 先创建目标窗口，出现异常时保留原组和活动页。
    const group = split
      ? { ...split, active: path, side, pages: [...split.pages, page] }
      : await makeGroup(root, side, [page], path);
    if (index !== undefined && split) {
      group.pages.pop();
      group.pages.splice(Math.max(index, group.pages.filter((p) => p.pinned).length), 0, page);
    }
    if (previous) mapPaths((name) => (name === path ? null : name));
    set({ groups: [...current.current.groups.filter((g) => g !== split), group] });
    focus(group.id);
  }
  function page(id: string, path?: string) {
    const g = current.current.groups.find((g) => g.id === id);
    return g?.pages.find((p) => p.path === (path ?? g.active));
  }
  // 仅提交开始保存时的内容，回执按文档实例定位，保留写入期间的后续输入。
  async function save(groupId?: string, path?: string, automatic = false, explicit = false) {
    const root = current.current.root;
    for (const g of current.current.groups)
      for (const p of g.pages) {
        if ((groupId && groupId !== g.id) || (path && path !== p.path)) continue;
        if (p.conflict || p.saving) {
          if (automatic) return false;
          locate(p.path);
          notify('请先处理 ' + p.path + ' 的保存状态。');
          return false;
        }
        if (!dirty(p)) continue;
        if (p.manualOnly && !explicit) {
          if (!automatic) {
            locate(p.path);
            notify(p.path + ' 已载入修改，请先手动保存或另存副本。');
          }
          return false;
        }
        const view = g.active === p.path ? editors.current.get(g.id) : undefined;
        if (view?.composing || view?.contentDOM.dataset.composing === 'true') {
          if (!automatic) notify('请先完成输入法选词。');
          return false;
        }
        update(p, { saving: true, error: undefined });
        try {
          const result = await api.save(p.path, p.text, p.baseline.revision, root, automatic);
          if (current.current.root !== root || page(g.id, p.path)?.key !== p.key) return false;
          if (!result.ok) {
            update(p, { saving: false, conflict: true, error: '磁盘版本已变化，请先另存或重读。' });
            if (!automatic) locate(p.path);
            return false;
          }
          if (page(g.id, p.path)?.text === p.text) auto.saved(p.key, p.text);
          update(p, {
            baseline: result.note,
            saving: false,
            error: undefined,
            conflict: false,
            manualOnly: false,
            recovered: undefined,
          });
          if (page(g.id, p.path)?.text !== p.text) return false;
        } catch (e) {
          if (current.current.root !== root || page(g.id, p.path)?.key !== p.key) return false;
          update(p, { saving: false, error: saveReason(e) });
          if (!automatic) {
            locate(p.path);
            notify(p.path + ' 保存失败，编辑内容仍在。');
          }
          return false;
        }
      }
    return true;
  }
  async function refresh() {
    const pages = current.current.groups.flatMap((g) => g.pages);
    for (const p of pages) {
      if (base(p.path) || p.saving) continue;
      const disk = await api.read(p.path).catch(() => undefined);
      if (!owner(p.path)?.pages.includes(p) || disk === undefined) continue;
      if (disk?.revision === p.baseline.revision) {
        if (p.conflict) update(p, { conflict: false, error: undefined });
        continue;
      }
      if (disk && !dirty(p)) update(p, fresh(p.path, disk));
      else if (!p.conflict) update(p, { conflict: true, error: '磁盘文件已变化或已移除，编辑内容已保留。' });
    }
  }
  const groups = layout.groups;
  const mountedWindows = useRef(new Set<string>());
  useEffect(() => {
    // 在 React 卸载旧门户、CodeMirror 移除动画帧之后再销毁子窗。
    const currentIds = new Set(groups.filter((g) => g.win).map((g) => g.id));
    for (const id of mountedWindows.current) if (!currentIds.has(id)) void api.dropPane(id);
    mountedWindows.current = currentIds;
  }, [groups]);
  const selected = groups.find((g) => g.id === focusId);
  const active = selected?.pages.find((p) => p.path === selected.active);
  const split = groups.find((g) => !g.win);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      groups.forEach((g) => {
        if (g.win) syncStyle(g.win);
      });
    });
    observer.observe(document.documentElement, { attributes: true });
    return () => observer.disconnect();
  }, [groups.map((g) => g.id).join()]);
  return {
    layout,
    current,
    jump,
    snapshot: () => snapshot(current.current),
    notify,
    auto,
    focus,
    focusId,
    focused,
    active,
    split,
    restore,
    set,
    page,
    save,
    add,
    locate,
    owner,
    refresh,
    editors,
    update,
    mapPaths,
    moved: (from: string, to: string) => mapPaths((p) => (under(p, from) ? to + p.slice(from.length) : p)),
    removed: (file: string) => mapPaths((p) => (under(p, file) ? null : p)),
  };
}
export type Panes = ReturnType<typeof usePanes>;
