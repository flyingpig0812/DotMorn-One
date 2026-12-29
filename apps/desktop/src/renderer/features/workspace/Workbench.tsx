import { tr, uiLabel } from '../../../i18n/index.ts';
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
      aria-label={tr('navigation.windowControls')}
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        type="button"
        className="icon-button"
        title={tr('navigation.minimizeWindow')}
        aria-label={tr('navigation.minimizeWindow')}
        onClick={() => void controls.minimize()}
      >
        <Minus size={16} />
      </button>
      <button
        type="button"
        className="icon-button"
        title={uiLabel(label)}
        aria-label={uiLabel(label)}
        onClick={() => void controls.toggleMaximize()}
      >
        {maximized ? <Copy size={14} /> : <Square size={13} />}
      </button>
      <button
        type="button"
        className="icon-button"
        data-window-close
        title={tr('navigation.closeWindow')}
        aria-label={tr('navigation.closeWindow')}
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
            title={uiLabel(railLabel)}
            aria-label={uiLabel(railLabel)}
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
              title={tr('navigation.toggleLeftSidebar')}
              aria-label={tr('navigation.toggleLeftSidebar')}
              aria-pressed={panels.left}
              onClick={() => toggle('left')}
            >
              <PanelLeftClose size={16} />
            </button>
            {taskMode ? <span>{tr('navigation.manageTasks')}</span> : libraryTools}
          </div>
        )}
      </div>
      <div className="document-top">
        {taskMode ? (
          <div className="task-workspace-title">
            <ListChecks size={16} />
            {tr('navigation.tasks')}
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
                title={tr('navigation.newTab')}
                aria-label={tr('navigation.newTab')}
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
          title={tr('navigation.toggleRightSidebar')}
          aria-label={tr('navigation.toggleRightSidebar')}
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
    <div className="library-shortcuts" role="toolbar" aria-label={tr('navigation.vaultTools')}>
      <button
        type="button"
        className="icon-button"
        title={tr('tasks.file')}
        aria-label={tr('tasks.file')}
        aria-pressed={selected === 'files'}
        disabled={!workspace || busy}
        onClick={openFiles}
      >
        <FolderOpen size={17} />
        <span className="rail-label">{tr('tasks.file')}</span>
      </button>
      <button
        type="button"
        className="icon-button"
        title={tr('navigation.search')}
        aria-label={tr('navigation.search')}
        disabled={!workspace || busy}
        onClick={search}
      >
        <Search size={17} />
        <span className="rail-label">{tr('navigation.search')}</span>
      </button>
      <button
        type="button"
        className="icon-button"
        title={tr('canvas.tags')}
        aria-label={tr('canvas.tags')}
        aria-pressed={selected === 'tags'}
        disabled={!workspace || busy}
        onClick={tags}
      >
        <Hash size={17} />
        <span className="rail-label">{tr('canvas.tags')}</span>
      </button>
      <button
        type="button"
        className="icon-button"
        title={tr('knowledge.quickAccess')}
        aria-label={tr('knowledge.quickAccess')}
        aria-pressed={selected === 'shortcuts'}
        disabled={!workspace || busy}
        onClick={shortcuts}
      >
        <Bookmark size={17} />
        <span className="rail-label">{tr('knowledge.quickAccess')}</span>
      </button>
    </div>
  );
}
export { LocationActions } from './LocationActions.tsx';
