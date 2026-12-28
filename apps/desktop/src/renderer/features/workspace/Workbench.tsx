import { platform as hostPlatform } from '../../../platform/index.ts';
import { shortTitle } from '../../../shared/locations.ts';
import { List, ChevronRight, Copy, Minus, Square } from 'lucide-react';
import { recentTabs, type TabHistory } from '../../../shared/workspace-view.ts';
import { PaneButtons, type OpenPane } from '../tabs/PaneButtons.tsx';
import { Popup } from '../../ui/Popup.tsx';
import { Pin } from 'lucide-react';
import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { WorkTab } from '../../../shared/workbench.ts';
import {
  Bookmark,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  FolderOpen,
  Hash,
  LayoutGrid,
  Link2Off,
  ListChecks,
  Network,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  Search,
  X,
  TableProperties,
} from 'lucide-react';

function WindowControls() {
  const controls = hostPlatform.shell.windowControls;
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!controls) return;
    // 双击标题栏或使用系统快捷键时，以主窗口的实际状态为准。
    let pending = true;
    const unsubscribe = controls.onMaximizedChange((value) => {
      pending = false;
      setMaximized(value);
    });
    void controls.isMaximized().then((value) => {
      if (pending) setMaximized(value);
    });
    return () => {
      pending = false;
      unsubscribe();
    };
  }, [controls]);
  if (!controls) return null;

  const label = maximized ? '还原窗口' : '最大化窗口';
  // 鼠标操作窗口时保留编辑器的输入焦点，键盘仍可通过 Tab 访问这些按钮。
  return (
    <div
      className="window-controls"
      role="group"
      aria-label="窗口控制"
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        type="button"
        className="icon-button"
        title="最小化窗口"
        aria-label="最小化窗口"
        onClick={() => void controls.minimize()}
      >
        <Minus size={16} />
      </button>
      <button
        type="button"
        className="icon-button"
        title={label}
        aria-label={label}
        onClick={() => void controls.toggleMaximize()}
      >
        {maximized ? <Copy size={14} /> : <Square size={13} />}
      </button>
      <button
        type="button"
        className="icon-button"
        title="关闭窗口"
        aria-label="关闭窗口"
        onClick={() => void controls.close()}
      >
        <X size={16} />
      </button>
    </div>
  );
}

function tabTitle(tab: WorkTab) {
  if (tab.kind === 'home') return '新标签页';
  if (tab.kind === 'graph') return '关系图谱';
  if (tab.kind === 'tasks') return '任务清单';
  if (tab.kind === 'properties') return '笔记属性';
  if (tab.kind === 'broken-links') return '断链检查';
  if (!('path' in tab)) return { assets: '附件管理', review: '知识库整理', share: '导入与导出' }[tab.kind];
  return tab.path
    .split('/')
    .at(-1)!
    .replace(/\.(md|canvas|base)$/i, '');
}

export function WorkbenchBar({
  conflicts,
  paths,
  tabHost,
  reverse,
  ratio,
  tabs,
  active,
  dirty,
  busy,
  panels,
  libraryTools,
  collapsed,
  toggleRail,
  toggle,
  activate,
  close,
  add,
  reorder,
  tabHistory,
  pane,
}: {
  conflicts: Set<string>;
  paths: string[];
  tabHost: (node: HTMLDivElement | null) => void;
  reverse: boolean;
  ratio: number;
  tabs: WorkTab[];
  active: string;
  dirty: boolean;
  busy: boolean;
  panels: { left: boolean; right: boolean };
  libraryTools: ReactNode;
  collapsed: boolean;
  toggleRail: () => void;
  toggle: (side: 'left' | 'right') => void;
  activate: (tab: WorkTab) => void;
  close: (tab: WorkTab, how?: 'one' | 'right' | 'other' | 'all') => void;
  pane: OpenPane;
  reorder: (tabs: WorkTab[]) => void;
  tabHistory: TabHistory;
  add: () => void;
}) {
  const taskMode = active === 'tasks';
  const railLabel = collapsed ? '展开导航' : '收起导航';
  return (
    <header className="workbench-bar">
      <div className="library-top">
        <div className="navigation-heading">
          {!collapsed && (
            <strong>
              <img src="./dotmorn-one.svg" alt="" width="21" height="21" />
              DotMorn One
            </strong>
          )}
          <button
            type="button"
            className="icon-button panel-toggle"
            title={railLabel}
            aria-label={railLabel}
            aria-expanded={!collapsed}
            onClick={toggleRail}
          >
            {collapsed ? <ChevronsRight size={17} /> : <ChevronsLeft size={17} />}
          </button>
        </div>
        {panels.left && (
          <div className="context-heading">
            <button
              type="button"
              className="icon-button panel-toggle"
              title="切换左侧栏"
              aria-label="切换左侧栏"
              aria-pressed={panels.left}
              onClick={() => toggle('left')}
            >
              <PanelLeftClose size={16} />
            </button>
            {taskMode ? <span>任务管理</span> : libraryTools}
          </div>
        )}
      </div>
      <div className="document-top">
        {taskMode ? (
          <div className="task-workspace-title">
            <ListChecks size={16} />
            任务清单
          </div>
        ) : (
          <>
            <div className="main-tab-host" style={{ flexBasis: ratio + '%' }}>
              <GroupTabs
                {...{ conflicts, paths, tabs, active, dirty, busy, activate, close, reorder, tabHistory, pane }}
              />
              <button
                type="button"
                className="icon-button add-tab"
                title="新建标签页"
                aria-label="新建标签页"
                disabled={busy}
                onClick={add}
              >
                <Plus size={17} />
              </button>
            </div>
            <div className={'split-tab-host' + (reverse ? ' reversed' : '')} ref={tabHost} />
          </>
        )}
      </div>
      {!taskMode && (
        <button
          type="button"
          className="icon-button panel-toggle right-toggle"
          title="切换右侧栏"
          aria-label="切换右侧栏"
          aria-pressed={panels.right}
          onClick={() => toggle('right')}
        >
          <PanelRightClose size={16} />
        </button>
      )}
      <WindowControls />
    </header>
  );
}

export function LibraryTools({
  workspace,
  busy,
  selected,
  openFiles,
  search,
  tags,
  shortcuts,
}: {
  workspace: boolean;
  busy: boolean;
  selected: 'files' | 'tags' | 'git' | 'shortcuts';
  openFiles: () => void;
  search: () => void;
  tags: () => void;
  shortcuts: () => void;
}) {
  return (
    <div className="library-shortcuts" role="toolbar" aria-label="笔记库工具">
      <button
        type="button"
        className="icon-button"
        title="文件"
        aria-label="文件"
        aria-pressed={selected === 'files'}
        disabled={!workspace || busy}
        onClick={openFiles}
      >
        <FolderOpen size={17} />
        <span className="rail-label">文件</span>
      </button>
      <button
        type="button"
        className="icon-button"
        title="搜索"
        aria-label="搜索"
        disabled={!workspace || busy}
        onClick={search}
      >
        <Search size={17} />
        <span className="rail-label">搜索</span>
      </button>
      <button
        type="button"
        className="icon-button"
        title="标签"
        aria-label="标签"
        aria-pressed={selected === 'tags'}
        disabled={!workspace || busy}
        onClick={tags}
      >
        <Hash size={17} />
        <span className="rail-label">标签</span>
      </button>
      <button
        type="button"
        className="icon-button"
        title="快捷入口"
        aria-label="快捷入口"
        aria-pressed={selected === 'shortcuts'}
        disabled={!workspace || busy}
        onClick={shortcuts}
      >
        <Bookmark size={17} />
        <span className="rail-label">快捷入口</span>
      </button>
    </div>
  );
}
export function GroupTabs({
  paths,
  conflicts,
  tabs,
  active,
  dirty,
  busy,
  activate,
  close,
  reorder,
  tabHistory,
  pane,
}: {
  paths?: string[];
  conflicts?: Set<string>;
  tabs: WorkTab[];
  active: string;
  dirty: boolean | Set<string>;
  busy: boolean;
  activate: (tab: WorkTab) => void;
  close: (tab: WorkTab, how?: 'one' | 'other' | 'right' | 'all') => void;
  reorder: (tabs: WorkTab[]) => void;
  tabHistory: TabHistory;
  pane?: OpenPane;
}) {
  const [menu, show] = useState<{ tab: WorkTab; x: number; y: number; owner: Document }>();
  const [picker, pop] = useState(false),
    [query, filter] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (picker) dialog.current?.showModal();
  }, [picker]);
  const results = tabs.filter(
    (t) => t.kind !== 'tasks' && ('path' in t ? t.path : tabTitle(t)).toLowerCase().includes(query.toLowerCase()),
  );
  function dismissPicker() {
    // 先退出原生模态状态，让浏览器把焦点交还给打开列表的按钮。
    dialog.current?.close();
    pop(false);
  }
  const choose = (t: WorkTab) => {
    dismissPicker();
    activate(t);
  };
  function pin(tab: WorkTab) {
    reorder(
      tabs
        .map((t) => (t === tab ? { ...t, pinned: !t.pinned } : t))
        .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned)),
    );
  }
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = strip.current;
    if (!element) return;
    const showActive = () => {
      const current = element.querySelector('.work-tab.active')?.getBoundingClientRect();
      if (!current) return;
      const bounds = element.getBoundingClientRect();
      if (current.left < bounds.left) element.scrollLeft -= bounds.left - current.left;
      else if (current.right > bounds.right) element.scrollLeft += current.right - bounds.right;
    };
    showActive();
    const observer = new ResizeObserver(showActive);
    observer.observe(element);
    return () => observer.disconnect();
  }, [active, tabs.length]);

  return (
    <>
      <div className="tab-strip" ref={strip} role="tablist" aria-label={pane ? '工作区标签页' : '编辑组标签页'}>
        {tabs
          .filter((tab) => tab.kind !== 'tasks')
          .map((tab) => {
            const Icon =
              tab.kind === 'properties' || tab.kind === 'base'
                ? TableProperties
                : tab.kind === 'broken-links'
                  ? Link2Off
                  : tab.kind === 'graph'
                    ? Network
                    : tab.kind === 'document' && /\.canvas$/i.test(tab.path)
                      ? LayoutGrid
                      : FileText;
            return (
              <div
                key={tab.id}
                draggable={!busy}
                onDragStart={(e) => e.dataTransfer.setData('mynode-tab', tab.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!busy) show({ tab, owner: e.currentTarget.ownerDocument, x: e.clientX, y: e.clientY });
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('mynode-tab')) e.preventDefault();
                }}
                onDrop={(e) => {
                  const at = tabs.findIndex((t) => t.id === e.dataTransfer.getData('mynode-tab'));
                  if (at < 0 || !!tabs[at].pinned !== !!tab.pinned) return;
                  const next = tabs.slice();
                  next.splice(tabs.indexOf(tab), 0, ...next.splice(at, 1));
                  reorder(next);
                }}
                className={'work-tab' + (tab.id === active ? ' active' : '')}
              >
                <button
                  type="button"
                  className="tab-label"
                  role="tab"
                  aria-selected={tab.id === active}
                  title={'path' in tab ? tab.path : tabTitle(tab)}
                  disabled={busy}
                  onClick={() => activate(tab)}
                >
                  {tab.kind !== 'document' || /\.canvas$/i.test(tab.path) ? (
                    <Icon size={14} aria-hidden="true" />
                  ) : null}
                  <span>
                    {'path' in tab
                      ? shortTitle(tab.path, paths ?? tabs.flatMap((t) => ('path' in t ? [t.path] : [])))
                      : tabTitle(tab)}
                  </span>
                  {(typeof dirty === 'boolean' ? tab.id === active && dirty : dirty.has(tab.id)) && (
                    <span className="dirty-dot" />
                  )}
                </button>
                {tab.pinned ? (
                  <button
                    type="button"
                    className="icon-button"
                    title="取消固定"
                    disabled={busy}
                    onClick={() => pin(tab)}
                  >
                    <Pin size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="icon-button tab-close"
                    title={'关闭 ' + tabTitle(tab)}
                    aria-label={'关闭标签 ' + tabTitle(tab)}
                    disabled={busy}
                    onClick={() => close(tab)}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            );
          })}
      </div>
      <button
        type="button"
        className="icon-button"
        title="已打开标签列表"
        aria-haspopup="dialog"
        aria-expanded={picker}
        disabled={busy}
        onClick={() => {
          filter('');
          pop(true);
        }}
      >
        <List size={15} />
      </button>
      {picker && (
        <dialog
          aria-label="已打开标签列表"
          aria-modal="true"
          className="dt-modal tab-picker"
          ref={dialog}
          onClose={() => pop(false)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
            // 搜索框有文字时，浏览器默认的 Esc 只会清空内容。
            e.preventDefault();
            e.stopPropagation();
            dismissPicker();
          }}
        >
          <div className="dt-row">
            <input
              className="dt-input"
              autoFocus
              type="search"
              placeholder="搜索打开的标签"
              value={query}
              onChange={(e) => filter(e.target.value)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === 'Enter' && results[0]) choose(results[0]);
              }}
            />
            <button type="button" onClick={dismissPicker}>
              关闭
            </button>
          </div>
          {results.map((t) => (
            <button
              type="button"
              key={t.id}
              className="dt-tab-result"
              aria-pressed={t.id === active}
              onClick={() => choose(t)}
            >
              {t.pinned ? '固定 · ' : ''}
              {'path' in t ? t.path : tabTitle(t)}
              {(typeof dirty === 'boolean' ? t.id === active && dirty : dirty.has(t.id)) ? ' · 未保存' : ''}
              {conflicts?.has(t.id) ? ' · 冲突' : ''}
            </button>
          ))}
        </dialog>
      )}
      {menu && (
        <Popup owner={menu.owner} title="标签操作" x={menu.x} y={menu.y} dismiss={() => show(undefined)}>
          {'path' in menu.tab && <LocationActions path={menu.tab.path} />}
          {pane && menu.tab.kind === 'document' && <PaneButtons path={menu.tab.path} open={pane} />}
          {'path' in menu.tab && (
            <button role="menuitem" onClick={() => pin(menu.tab)}>
              {menu.tab.pinned ? '取消固定' : '固定标签页'}
            </button>
          )}
          {(
            [
              ['one', '关闭当前标签页'],
              ['other', '关闭其他标签页'],
              ['right', '关闭右侧标签页'],
              ['all', '关闭全部未固定标签页'],
            ] as const
          ).map(([id, label]) => (
            <button
              role="menuitem"
              key={id}
              disabled={id === 'one' && menu.tab.pinned}
              onClick={() => close(menu.tab, id)}
            >
              {label}
            </button>
          ))}
          <hr />
          <RecentMenu history={tabHistory} />
        </Popup>
      )}
    </>
  );
}

function RecentMenu({ history }: { history: TabHistory }) {
  const { rows, batch } = recentTabs(history.read());
  const [open, setOpen] = useState<'hover' | 'focus'>();
  const trigger = useRef<HTMLButtonElement>(null);
  const submenu = useRef<HTMLDivElement>(null);
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelHide = () => clearTimeout(hide.current);
  useLayoutEffect(() => {
    const button = trigger.current,
      panel = submenu.current;
    if (!open || !button || !panel) return;
    const parent = button.closest<HTMLElement>('[role=menu]')!;
    const win = button.ownerDocument.defaultView!;
    const place = () => {
      const rect = parent.getBoundingClientRect();
      const maxLeft = win.innerWidth - panel.offsetWidth - 6;
      const left = rect.right - 5 <= maxLeft ? rect.right - 5 : rect.left - panel.offsetWidth + 5;
      panel.style.left = Math.max(6, Math.min(left, maxLeft)) + 'px';
      panel.style.top =
        Math.max(44, Math.min(button.getBoundingClientRect().top - 5, win.innerHeight - panel.offsetHeight - 6)) +
        'px';
    };
    place();
    if (open === 'focus') panel.querySelector('button')?.focus();
    parent.addEventListener('scroll', place);
    return () => {
      cancelHide();
      parent.removeEventListener('scroll', place);
    };
  }, [open, rows.length, batch.length]);
  const empty = !rows.length;
  const paths = rows.map((row) => row.path);
  const shortcut = history.shortcut;
  return (
    <>
      <button
        role="menuitem"
        aria-label="恢复关闭的标签"
        disabled={empty}
        onClick={() => history.reopen()}
        onFocus={() => setOpen(undefined)}
      >
        恢复关闭的标签{shortcut && <kbd>{shortcut}</kbd>}
      </button>
      <div
        onPointerEnter={cancelHide}
        onPointerLeave={() => {
          if (open !== 'hover') return;
          cancelHide();
          hide.current = setTimeout(() => setOpen(undefined), 220);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' && e.target === trigger.current && !empty) {
            e.preventDefault();
            e.stopPropagation();
            setOpen('focus');
          } else if (open && (e.key === 'ArrowLeft' || e.key === 'Escape')) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(undefined);
            trigger.current?.focus();
          }
        }}
      >
        <button
          role="menuitem"
          ref={trigger}
          aria-haspopup="menu"
          aria-expanded={!!open}
          disabled={empty}
          onPointerEnter={() => {
            if (!empty && !open) setOpen('hover');
          }}
          onClick={(e) => {
            e.stopPropagation();
            setOpen('focus');
          }}
        >
          最近关闭的标签
          <ChevronRight className="file-menu-arrow" />
        </button>
        {open && !empty && (
          <div
            className="file-context-menu file-folder-menu tab-recent-menu"
            ref={submenu}
            role="menu"
            aria-label="最近关闭的标签"
          >
            {rows.map((row) => (
              <button key={row.path} role="menuitem" title={row.path} onClick={() => history.reopen([row])}>
                <FileText />
                <span>{shortTitle(row.path, paths)}</span>
              </button>
            ))}
            {batch.length > 1 && (
              <>
                <hr />
                <button role="menuitem" onClick={() => history.reopen(batch)}>
                  恢复上次关闭的 {batch.length} 个标签
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

export function LocationActions({ path }: { path: string }) {
  return (
    <>
      {(
        [
          ['locate', '在文件树中定位'],
          ['relative', '复制相对路径'],
          ['reveal', '在资源管理器中显示'],
        ] as const
      ).map(([tool, label]) => (
        <button
          role="menuitem"
          key={tool}
          onClick={() => window.dispatchEvent(new CustomEvent('dt-location', { detail: { path, tool } }))}
        >
          {label}
        </button>
      ))}
    </>
  );
}
