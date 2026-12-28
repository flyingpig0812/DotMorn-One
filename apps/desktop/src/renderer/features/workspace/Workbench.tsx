import { platform as hostPlatform } from '../../../platform/index.ts';
import { Copy, Minus, Square } from 'lucide-react';
import { type TabHistory } from '../../../shared/workspace-view.ts';
import { type OpenPane } from '../tabs/PaneButtons.tsx';
import { useState, useEffect } from 'react';
import type { ReactNode } from 'react';
import type { WorkTab } from '../../../shared/workbench.ts';
import {
  Bookmark,
  ChevronsLeft,
  ChevronsRight,
  FolderOpen,
  Hash,
  ListChecks,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  Search,
  X,
} from 'lucide-react';

import { GroupTabs } from './GroupTabs.tsx';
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
export { LocationActions } from './LocationActions.tsx';
