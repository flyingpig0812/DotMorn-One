import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { SidebarGrip } from '../../ui/SidebarGrip.tsx';
import { useEffect, useMemo } from 'react';
import { LibraryTools } from './Workbench.tsx';
import { isCanvas } from '../../../shared/format.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { WorkspaceStateModel } from './useWorkspaceState.ts';
import type { GitStateModel } from '../sync/useGitState.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { WorkspaceDerivedModel } from './useWorkspaceDerived.ts';
import type { KnowledgeStateModel } from '../knowledge/useKnowledgeState.ts';
import type { TaskNavigationModel } from '../tasks/useTaskNavigation.ts';
import type { NotificationsModel } from './useNotifications.ts';
import type { TaskStateModel } from '../tasks/useTaskState.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { LibraryUiModel } from './useLibraryUi.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { FileActionsModel } from '../files/useFileActions.ts';
import type { NoteToolsModel } from '../knowledge/useNoteTools.ts';
import type { AppearanceStateModel } from '../settings/useAppearanceState.ts';

export function useLayout(
  {
    draftStatePort,
    workspaceStatePort,
    gitStatePort,
    knowledgeStatePort,
    taskStatePort,
    tabStatePort,
    libraryUiPort,
    appearanceStatePort,
  }: {
    draftStatePort: DraftStateModel;
    workspaceStatePort: WorkspaceStateModel;
    gitStatePort: GitStateModel;
    knowledgeStatePort: KnowledgeStateModel;
    taskStatePort: TaskStateModel;
    tabStatePort: TabStateModel;
    libraryUiPort: LibraryUiModel;
    appearanceStatePort: AppearanceStateModel;
  },
  {
    documentSavePort,
    workspaceDerivedPort,
    documentTabsPort,
  }: {
    documentSavePort: DocumentSaveModel;
    workspaceDerivedPort: WorkspaceDerivedModel;
    documentTabsPort: DocumentTabsModel;
  },
  { taskNavigationPort }: { taskNavigationPort: TaskNavigationModel },
  notificationsPort: NotificationsModel,
  fileActionsPort: FileActionsModel,
  noteToolsPort: NoteToolsModel,
) {
  const { draft, saveState, busy, busyRef } = draftStatePort;
  const { workspace, index } = workspaceStatePort;
  const { gitHistory } = gitStatePort;
  const { panes, focusedNote, independent, updateDraft, sync } = documentSavePort;
  const { reportText } = workspaceDerivedPort;
  const { leftView, setSearchTag } = knowledgeStatePort;
  const { showSide, openTasks } = taskNavigationPort;
  const { activeTab } = notificationsPort;
  const { taskSidebar, setTaskSidebar } = taskStatePort;
  const { panels, railCollapsed, manual, width, override, setPanels } = tabStatePort;
  const { configure, settings } = libraryUiPort;
  const { showTab, newHome } = documentTabsPort;
  const { showCreate } = fileActionsPort;
  const { daily } = noteToolsPort;
  const { theme } = appearanceStatePort;
  const canvasActive = draft !== null && isCanvas(draft.path);
  const changed = draft !== null && draft.text !== draft.baseline.text;
  const inConflict = draft?.conflict !== undefined;
  const status = inConflict
    ? '检测到外部变更'
    : saveState === 'saving'
      ? '正在保存…'
      : saveState === 'error'
        ? '保存失败'
        : changed
          ? '未保存'
          : draft
            ? '已保存到本地'
            : workspace
              ? '笔记库已打开'
              : busy
                ? '正在读取…'
                : '未打开笔记库';

  const compared =
    gitHistory &&
    panes.owner(gitHistory.file)?.pages.find((p) => p.path === gitHistory.file && p.path !== draft?.path);
  const wordCount = useMemo(() => {
    if (!focusedNote?.path.toLowerCase().endsWith('.md')) return null;
    let count = 0;
    const words = /\p{Script=Han}|[\p{Script=Latin}\p{Number}_]+|[\p{Letter}]/gu;
    while (words.exec(reportText)) count++;
    return count;
  }, [reportText, focusedNote?.path]);
  const focusedKey = independent?.key ?? (draft ? String(draft.editorKey) : undefined);
  const libraryTools = (
    <LibraryTools
      workspace={!!workspace}
      busy={busy}
      selected={leftView}
      openFiles={() => showSide('files')}
      search={() => setSearchTag('')}
      tags={() => showSide('tags')}
      shortcuts={() => showSide('shortcuts')}
    />
  );

  const taskMode = activeTab.kind === 'tasks';
  const sidebar = taskMode ? taskSidebar : panels.left;
  const compactRail = railCollapsed || (!manual.rail && width < 1200);
  const inspector = !taskMode && panels.right && (manual.right || width >= 1000);
  const togglePanel = (side: 'left' | 'right') => {
    if (taskMode) setTaskSidebar((old) => !old);
    else if (side === 'right') {
      override((old) => ({ ...old, right: true }));
      setPanels((old) => ({ ...old, right: !inspector }));
    } else setPanels((old) => ({ ...old, left: !old.left }));
  };

  const { widths } = panes.layout;
  // 只在手动调整后指定宽度。窗口缩小时，保留编辑区域与原生标题栏按钮的空间。
  const sideSize = (value?: number) => (value ? 'min(' + value + 'px,max(184px,28vw))' : undefined);
  useEffect(() =>
    hostPlatform.shell.onTrayAction((cmd) => {
      if (cmd === 'update') {
        void hostPlatform.updates.updateCommand('show');
        return;
      }
      if (busyRef.current || document.querySelector('.modal-layer:not([style*="display: none"])')) return;
      if (cmd === 'settings') {
        configure(true);
        return;
      }
      if (!workspace) return;
      if (cmd === 'note') {
        if (taskMode) {
          showTab(newHome(), false);
          updateDraft(null);
        }
        showCreate('new');
      }
      if (cmd === 'daily') daily();
      if (cmd === 'task') openTasks(null, true);
      if (cmd === 'today' || cmd === 'overdue') openTasks(cmd === 'today' ? '今天到期' : '已逾期');
      if (cmd === 'sync') {
        if (sync.state.hasConflict) sync.open('冲突');
        else if (!sync.state.busy && !sync.state.config.paused)
          void sync.request({ kind: 'preview' }).then((r) => {
            if (r.error || r.plan) sync.open(r.hasConflict ? '冲突' : '同步');
          });
      }
    }),
  );
  useEffect(() => {
    const s = sync.state,
      c = s.config,
      css = getComputedStyle(document.documentElement);
    const active = c.provider !== 'local' && c.provider !== 'external';
    const caption = !active
      ? c.provider === 'local'
        ? '仅保存在本机'
        : '由外部程序同步'
      : s.busy
        ? '正在同步…'
        : c.paused
          ? '同步已暂停'
          : s.hasConflict
            ? '存在文件冲突'
            : s.error
              ? '同步失败'
              : s.retryAt
                ? '等待重试'
                : s.blocked
                  ? '同步待处理'
                  : s.last
                    ? tr('sync.lastSync') + ' ' + new Date(s.last).toLocaleString(displayLocale())
                    : '尚未同步';
    void hostPlatform.shell.trayStatus({
      root: workspace?.root || '',
      caption: uiMessage(caption),
      canSync: active && !c.paused && !s.busy,
      conflict: !!s.hasConflict,
      font: css.getPropertyValue('--note-font'),
      accent: css.getPropertyValue('--accent'),
      scale: Math.max(0.88, Math.min(1.25, (parseFloat(css.getPropertyValue('--note-font-size')) || 15) / 15)),
    });
  }, [workspace?.root, sync.state, theme, settings, index, displayLocale()]);
  const sidebarStyle = {
    '--left-choice': sideSize(widths.left),
    '--right-choice': sideSize(widths.right),
  } as React.CSSProperties;
  const resizeSidebar = (side: 'left' | 'right') => (
    <SidebarGrip side={side} widths={widths} change={(next, remember) => panes.set({ widths: next }, remember)} />
  );
  return {
    sidebarStyle,
    sidebar,
    inspector,
    compactRail,
    taskMode,
    inConflict,
    changed,
    libraryTools,
    togglePanel,
    focusedKey,
    status,
    wordCount,
    resizeSidebar,
    canvasActive,
    compared,
  };
}
export type LayoutModel = ReturnType<typeof useLayout>;
