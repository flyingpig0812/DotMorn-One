import { command } from '../features/settings/keyboard-shortcuts.ts';
import { useEffect } from 'react';
import type { DocumentSaveModel } from '../features/editor/useDocumentSave.ts';
import type { TabStateModel } from '../features/tabs/useTabState.ts';
import type { DraftStateModel } from '../features/editor/useDraftState.ts';
import type { LibraryUiModel } from '../features/workspace/useLibraryUi.ts';
import type { WorkspaceStateModel } from '../features/workspace/useWorkspaceState.ts';
import type { TabHistoryModel } from '../features/tabs/useTabHistory.ts';
import type { KnowledgeStateModel } from '../features/knowledge/useKnowledgeState.ts';
import type { TaskStateModel } from '../features/tasks/useTaskState.ts';
import type { FileActionsModel } from '../features/files/useFileActions.ts';
import type { DocumentTabsModel } from '../features/tabs/useDocumentTabs.ts';

export function useAppShortcuts(
  {
    documentSavePort,
    documentTabsPort,
  }: { documentSavePort: DocumentSaveModel; documentTabsPort: DocumentTabsModel },
  {
    tabStatePort,
    draftStatePort,
    libraryUiPort,
    workspaceStatePort,
    knowledgeStatePort,
    taskStatePort,
  }: {
    tabStatePort: TabStateModel;
    draftStatePort: DraftStateModel;
    libraryUiPort: LibraryUiModel;
    workspaceStatePort: WorkspaceStateModel;
    knowledgeStatePort: KnowledgeStateModel;
    taskStatePort: TaskStateModel;
  },
  { tabHistoryPort }: { tabHistoryPort: TabHistoryModel },
  fileActionsPort: FileActionsModel,
) {
  const { panes, run, save } = documentSavePort;
  const { tabsRef } = tabStatePort;
  const { busyRef, draftRef } = draftStatePort;
  const { configure } = libraryUiPort;
  const { workspaceRef } = workspaceStatePort;
  const { closePane, closeTab, reopen } = tabHistoryPort;
  const { setSearchTag } = knowledgeStatePort;
  const { setQuickAddRequested } = taskStatePort;
  const { showCreate } = fileActionsPort;
  const { addTab } = documentTabsPort;
  // 独立窗口使用自己的 DOM。每个窗口仅绑定一次，命令读取事件发生时的活动标签。
  const windowIds = panes.layout.groups.map((g) => g.id).join('|');
  useEffect(() => {
    const bind = (win: Window, windowId = '') => {
      const keyboard = (event: KeyboardEvent) => {
        if (event.isComposing || event.defaultPrevented || !(event.ctrlKey || event.metaKey || event.altKey))
          return;
        const target = event.target as Element | null;
        if (target?.closest?.('.file-context-menu,.file-rename,.new-entry,[role="menu"],[aria-modal="true"]'))
          return;
        const key = command(event, !windowId && tabsRef.current.active === 'tasks');
        if (!key) return;
        if (
          document.querySelector('[aria-modal="true"]') ||
          win.document.querySelector('[role="menu"]:not([popover]), [role="menu"]:popover-open')
        ) {
          if (key === 'w') event.preventDefault();
          return;
        }
        if (target?.closest?.('input,select,textarea') && key !== 's' && key !== 'w') return;
        event.preventDefault();
        if (busyRef.current || event.repeat) return;
        const id =
          windowId || (panes.focused.current === 'split' && tabsRef.current.active !== 'tasks' ? 'split' : '');
        const page = id ? panes.page(id) : undefined;
        if (windowId && !page) return;
        if (key === ',') {
          window.focus();
          configure(true);
          return;
        }
        if (!workspaceRef.current) return;
        if (key === 'w') {
          if (page) {
            closePane(id, page.path);
            return;
          }
          const tab = tabsRef.current.tabs.find((t) => t.id === tabsRef.current.active);
          if (tab) closeTab(tab);
        } else if (key === 's') {
          void run(async () => {
            if (page && page.path !== draftRef.current?.path) await panes.save(id, page.path, false, true);
            else await save(false, false, true);
          });
        } else {
          if (windowId) window.focus();
          if (key === 'o' || key === 'p') setSearchTag('');
          else if (key === 'task') setQuickAddRequested((n) => n + 1);
          else if (key === 'n') showCreate('new');
          else if (key === 'reopen') void reopen();
          else if (key === 't') {
            panes.focus();
            addTab();
          }
        }
      };
      win.addEventListener('keydown', keyboard, true);
      return () => win.removeEventListener('keydown', keyboard, true);
    };
    const unbind = [
      bind(window),
      ...panes.current.current.groups.flatMap((g) => (g.win ? [bind(g.win, g.id)] : [])),
    ];
    return () => unbind.forEach((remove) => remove());
  }, [windowIds]);
}
