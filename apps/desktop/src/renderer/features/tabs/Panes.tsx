import type { Side } from './PaneButtons.tsx';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, Combine } from 'lucide-react';
import type { EditorView } from 'codemirror';
import type { Note, NoteChoice, Workspace, IndexState } from '../../../shared/contracts.ts';
import { GroupTabs } from '../workspace/Workbench.tsx';
import { sideWidths, type SideWidths, type TabHistory } from '../../../shared/workspace-view.ts';
import { NoteHeader } from '../editor/NoteHeader.tsx';
import type { WorkTab, EditorMode } from '../../../shared/workbench.ts';
import type { AutoSave } from '../editor/auto-save.ts';
import type { DraftKey } from '../../../shared/drafts.ts';
import { Editor, lockEditor, format } from '../editor/EditorEntry.tsx';
import { useLineJump } from '../workspace/navigation.ts';
import { EditorToolbar } from '../editor/EditorToolbar.tsx';
import { readLocal, writeLocal } from '../../lib/local.ts';
import { wikiResolver } from '../../../shared/knowledge.ts';
import { under } from '../../../shared/file-management.ts';
import { SaveStatus, ConflictCompare } from '../editor/SaveStatus.tsx';
import { saveReason } from '../../../shared/drafts.ts';
const Preview = lazy(() => import('../editor/Preview.tsx').then((m) => ({ default: m.Preview })));
const Canvas = lazy(() => import('../canvas/CanvasView.tsx').then((m) => ({ default: m.CanvasView })));
const Base = lazy(() => import('../bases/BaseView.tsx').then((m) => ({ default: m.BaseView })));
const api = hostPlatform.desktop;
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
type Group = { side: Side; id: string; win?: Window; pages: Page[]; active: string };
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
const dirty = (p: Page) => p.text !== p.baseline.text;
const base = (path: string) => /\.base$/i.test(path);
const fresh = (path: string, n: Note): Page => ({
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
async function read(path: string) {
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
type Panes = ReturnType<typeof usePanes>;
export function PaneLayout({
  panes: p,
  tabHost,
  children,
  notes,
  main,
  mainText,
  join,
  run,
  busy,
  open,
  hidden,
  index,
  attachments,
  refresh,
  closePage,
  tabHistory,
  star,
  favorites,
  history,
  followLink,
  followWiki,
}: {
  tabHost: HTMLDivElement | null;
  closePage: (id: string, path: string, how?: string) => void;
  tabHistory: TabHistory;
  star: (path: string) => void;
  favorites: string[];
  history: (path: string) => void;
  followLink: (href: string, path: string, doc: Document) => void;
  followWiki: (target: string) => void;
  panes: Panes;
  children: ReactNode;
  notes: NoteChoice[];
  main?: string;
  mainText?: string;
  join: (paths: string[]) => Promise<boolean>;
  run: (fn: () => Promise<void>) => void;
  busy: boolean;
  open: (path: string) => Promise<void>;
  hidden: boolean;
  index: IndexState | null;
  attachments: (files: File[], v: EditorView, pos?: number) => void;
  refresh: () => Promise<void>;
}) {
  const { layout, split } = p,
    vertical = split?.side === 'bottom';
  const host = useRef<HTMLDivElement>(null);
  const [compact, narrow] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => narrow(e.contentRect.width < 600));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  function close(g: Group, merge = false, path?: string) {
    run(async () => {
      if (!(await p.save(g.id, path))) return;
      const list = g.pages.filter((t) => !path || t.path === path).map((t) => t.path);
      if (merge && !(await join(list))) return;
      p.mapPaths((t) => (list.includes(t) ? null : t));
    });
  }
  useEffect(() =>
    api.onPaneClose((id) => {
      const g = p.current.current.groups.find((t) => t.id === id);
      if (g) close(g);
    }),
  );
  function render(g: Group) {
    const item = g.pages.find((page) => page.path === g.active)!;
    const { path, text } = item,
      mode = item.mode ?? '即时预览';
    const tabs: WorkTab[] = g.pages.map((t) => ({
      id: t.key,
      path: t.path,
      kind: base(t.path) ? 'base' : 'document',
      pinned: t.pinned,
    }));
    const byTab = (tab: WorkTab) => g.pages.find((t) => t.key === tab.id)!;
    const link = (href: string) => followLink(href, path, g.win?.document ?? document);
    const editor = () => p.editors.current.get(g.id);
    const shared = main === path;
    const save = () =>
      run(async () => {
        if (await p.save(g.id, path, false, true)) await refresh();
      });
    const head = (
      <div className="pane-head">
        <GroupTabs
          paths={Array.from(new Set([...notes.map((n) => n.path), ...g.pages.map((t) => t.path)]))}
          conflicts={new Set(g.pages.filter((t) => t.conflict).map((t) => t.key))}
          tabs={tabs}
          active={item.key}
          dirty={new Set(g.pages.filter(dirty).map((t) => t.key))}
          busy={busy}
          activate={(tab) => p.locate(byTab(tab).path)}
          close={(tab, how) => closePage(g.id, byTab(tab).path, how)}
          reorder={(list) =>
            p.set({
              groups: p.current.current.groups.map((t) =>
                t.id !== g.id ? t : { ...t, pages: list.map((tab) => ({ ...byTab(tab), pinned: tab.pinned })) },
              ),
            })
          }
          tabHistory={tabHistory}
        />
        {!g.win && (
          <button title="交换位置" onClick={() => p.set({ reverse: !layout.reverse })}>
            <ArrowLeftRight size={15} />
          </button>
        )}
        <button title={g.win ? '移回主窗口' : '合并编辑组'} disabled={busy} onClick={() => close(g, true)}>
          <Combine size={15} />
        </button>
      </div>
    );
    const body = (
      <section
        key={g.id}
        className={'work aux-group' + (g.win ? ' popped' : '')}
        aria-label="第二编辑组"
        onFocusCapture={() => p.focus(g.id)}
        onPointerDownCapture={() => p.focus(g.id)}
      >
        {!g.win && !vertical && !compact && !hidden && tabHost ? createPortal(head, tabHost) : head}
        {!base(path) && (
          <NoteHeader
            path={path}
            busy={busy}
            dirty={dirty(item)}
            blocked={!!item.conflict || shared}
            favorite={favorites.includes(path)}
            star={() => star(path)}
            mode={mode}
            change={(mode) => p.update(item, { mode }, true)}
            history={() => history(path)}
            save={save}
          />
        )}
        {!shared && (item.error || (item.manualOnly && dirty(item))) && (
          <div className={item.error ? 'banner error save-failure' : 'draft-banner'}>
            <span>{item.error || '已载入修改，确认保存后才会写入原文件。'}</span>
            {item.conflict ? (
              <ConflictCompare file={path} text={text} root={layout.root} />
            ) : (
              item.error &&
              dirty(item) && (
                <button className="button" disabled={busy} onClick={save}>
                  重试保存
                </button>
              )
            )}
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const name = '恢复-' + Date.now();
                  if (/\.canvas$/i.test(path)) await api.createCanvas(name, text);
                  else await api.create(name, text);
                  const disk = await read(path);
                  p.auto.forget(item.key);
                  if (disk) p.update(item, fresh(path, disk));
                  else p.removed(path);
                  await refresh();
                })
              }
            >
              另存副本
            </button>
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (dirty(item) && !confirm('放弃当前窗格草稿并重读磁盘？')) return;
                  const n = await read(path);
                  p.auto.forget(item.key);
                  if (n) p.update(item, fresh(path, n));
                  else p.removed(path);
                })
              }
            >
              重读磁盘
            </button>
          </div>
        )}
        <Suspense fallback="加载中…">
          {base(path) ? (
            <Base
              root={layout.root}
              path={path}
              index={index}
              busy={busy}
              open={open}
              save={async (c) => {
                const r = await api.setNoteProperty({ ...c, root: layout.root });
                await refresh();
                return r;
              }}
              onBatchSaved={refresh}
            />
          ) : /\.canvas$/i.test(path) ? (
            <Canvas
              text={shared ? (mainText ?? text) : text}
              notes={notes}
              change={(text) => p.update(item, { text })}
              disabled={busy || shared}
              openFile={open}
              openLink={(url) => void api.openLink(url)}
              loadImage={(file) => api.image('root.md', file)}
            />
          ) : shared ? (
            <div className="preview">
              对照阅读 · 在主编辑组修改<pre>{mainText ?? text}</pre>
            </div>
          ) : (
            <>
              {mode !== '阅读' && (
                <EditorToolbar
                  disabled={busy}
                  act={(action) => {
                    const v = editor();
                    if (v) {
                      const err = format(v, action);
                      if (err) p.notify(err);
                    }
                  }}
                />
              )}
              <div className={'document ' + (mode === '分栏' ? 'split' : '')}>
                <Editor
                  jump={
                    !busy && p.focusId === g.id ? p.jump.forEditor(layout.root, g.id, item.key, path) : undefined
                  }
                  tableKey={JSON.stringify([layout.root, path])}
                  key={item.key}
                  initial={text}
                  selection={item.selection}
                  hidden={mode === '阅读'}
                  live={mode === '即时预览'}
                  choices={notes}
                  onChange={(value) => {
                    const latest = p.owner(path)?.pages.find((t) => t.key === item.key);
                    if (latest) p.update(latest, { text: value });
                  }}
                  onAttachments={attachments}
                  loadImage={(href) => api.image(path, href)}
                  openLink={(kind, v) => {
                    if (/^https?:/i.test(v)) void api.openLink(v);
                    else if (kind === 'wiki') followWiki(v);
                    else link(v);
                  }}
                  onReady={(v, owner) => {
                    if (v) {
                      p.editors.current.set(g.id, v);
                      lockEditor(v, busy);
                    } else if (p.editors.current.get(g.id) === owner) p.editors.current.delete(g.id);
                  }}
                />
                {(mode === '阅读' || mode === '分栏') && (
                  <div className="preview">
                    <Preview
                      desktop={api}
                      root={layout.root}
                      note={path}
                      text={text}
                      openNote={link}
                      openWiki={followWiki}
                      resolveWiki={wikiResolver(notes)}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </Suspense>
        {g.win && (
          <footer className="status">
            <SaveStatus
              auto={p.auto}
              editor={base(path) ? undefined : item.key}
              normal={pageStatus(item)}
              error={item.error}
              retry={item.error && !item.conflict ? save : undefined}
            />
            <span>
              {path} · {text.length} 字符
            </span>
          </footer>
        )}
      </section>
    );
    return g.win ? createPortal(body, g.win.document.body, g.id) : body;
  }
  const show = !!split && !hidden;
  const small = show && compact && !vertical;
  const second = small && p.focusId === 'split';
  return (
    <div ref={host} className={'pane-layout' + (vertical ? ' stacked' : '') + (layout.reverse ? ' reversed' : '')}>
      {small && (
        <button className="button switch-pane" onClick={() => p.focus(second ? '' : 'split')}>
          {second ? '主编辑组' : '第二编辑组'}
        </button>
      )}
      <div
        className="primary-group"
        style={{ flex: show && !small ? '0 0 ' + layout.ratio + '%' : '1', display: second ? 'none' : undefined }}
        onFocusCapture={() => p.focus()}
        onPointerDownCapture={() => p.focus()}
      >
        {children}
      </div>
      {show && !small && (
        <div
          className="split-grip"
          role="separator"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const rect = host.current!.getBoundingClientRect(),
              part =
                100 * (vertical ? (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width);
            p.set({ ratio: Math.max(22, Math.min(78, layout.reverse ? 100 - part : part)) });
          }}
        />
      )}
      {layout.groups.map((g) =>
        g.win ? (
          render(g)
        ) : (
          <div key={g.id} className="secondary-group" hidden={!show || (small && !second)}>
            {render(g)}
          </div>
        ),
      )}
    </div>
  );
}
