import { hasFileRequest, onFileRequest, takeFileRequest } from '../../../platform/associated.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { defaultRestore, mergePaneTabs, restorePreferences } from '../../../shared/workspace-view.ts';
import { savedPanes, type SavedPanes } from '../tabs/Panes.tsx';
import { useEffect } from 'react';
import type { Note, Workspace } from '../../../shared/contracts.ts';
import { readLocal } from '../../lib/local.ts';
import { inboxView } from '../../../shared/task-view.ts';
import { describe } from '../../../shared/errors.ts';
import { workspacePaths } from './workbenchModel.ts';
import type { WorkspaceStateModel } from './useWorkspaceState.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { KnowledgeStateModel } from '../knowledge/useKnowledgeState.ts';
import type { TaskStateModel } from '../tasks/useTaskState.ts';
import type { LibraryUiModel } from './useLibraryUi.ts';
import type { TaskNavigationModel } from '../tasks/useTaskNavigation.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { DraftRecoveryModel } from '../recovery/useDraftRecovery.ts';
import type { IndexRefreshModel } from '../background/useIndexRefresh.ts';
import type { AppearanceStateModel } from '../settings/useAppearanceState.ts';
import type { NavigationModel } from './useNavigation.ts';
import type { GitStateModel } from '../sync/useGitState.ts';

export function useWorkspace(
  {
    workspaceStatePort,
    tabStatePort,
    knowledgeStatePort,
    taskStatePort,
    libraryUiPort,
    draftStatePort,
    appearanceStatePort,
    gitStatePort,
  }: {
    workspaceStatePort: WorkspaceStateModel;
    tabStatePort: TabStateModel;
    knowledgeStatePort: KnowledgeStateModel;
    taskStatePort: TaskStateModel;
    libraryUiPort: LibraryUiModel;
    draftStatePort: DraftStateModel;
    appearanceStatePort: AppearanceStateModel;
    gitStatePort: GitStateModel;
  },
  {
    taskNavigationPort,
    navigationPort,
  }: { taskNavigationPort: TaskNavigationModel; navigationPort: NavigationModel },
  {
    documentTabsPort,
    documentSavePort,
    indexRefreshPort,
  }: {
    documentTabsPort: DocumentTabsModel;
    documentSavePort: DocumentSaveModel;
    indexRefreshPort: IndexRefreshModel;
  },
  draftRecoveryPort: DraftRecoveryModel,
) {
  const { workspaceRef, wakeFile, pendingPath, setPendingPath, workspace, filePending, setIndex } =
    workspaceStatePort;
  const { tabsRef, layoutRef, setRailCollapsed, override, notePosition, nextTab, setMode, setPanels } =
    tabStatePort;
  const { shortcutsRef, setSearchTag, setGraph, setLeftView, setBacklinks } = knowledgeStatePort;
  const { setTaskReminder, setTaskSidebar, setQuickAddRequested } = taskStatePort;
  const {
    sourceForShare,
    seed,
    setCloneURL,
    nameLibrary,
    setFileAction,
    setCreateAs,
    selectRemote,
    configure,
    startSyncPage,
    versionFor,
    historyVisible,
  } = libraryUiPort;
  const { changeTaskView } = taskNavigationPort;
  const { updateShortcuts, newHome, applyTabs, acceptNote } = documentTabsPort;
  const { updateDraft, updateWorkspace, panes, auto, sync, run, save } = documentSavePort;
  const { deferRecovery, showRecovery, draftRef, busy, busyRef, setMessage, setSaveState } = draftStatePort;
  const { refreshDrafts } = draftRecoveryPort;
  const { refreshIndex } = indexRefreshPort;
  const { themeWriter } = appearanceStatePort;
  const { open } = navigationPort;
  const { setGitState, setGitNotice, setGitDiff, setGitHistory, setHistoryVersion } = gitStatePort;
  async function rememberWorkspace() {
    const root = workspaceRef.current?.root;
    if (!root) return true;
    try {
      await hostPlatform.workspace.saveSession(root, {
        ...tabsRef.current,
        ...layoutRef.current,
        ...shortcutsRef.current,
      });
      return true;
    } catch (error) {
      console.warn('无法记录笔记库布局', describe(error));
      return false;
    }
  }

  async function restoreWorkspace(next: Workspace, source: 'startup' | 'vault' | SavedPanes = 'vault') {
    const session = next.session;
    const named = typeof source === 'object';
    const prefs = restorePreferences(readLocal('workspaceRestore', defaultRestore));
    const useLayout = named || prefs.layout;
    const useTabs = source !== 'startup' || prefs.tabs;
    const stored = named ? source : savedPanes(next.root);
    const groups = Array.isArray(stored.groups) ? stored.groups : [];
    if (workspaceRef.current?.root !== next.root) {
      setTaskReminder(null);
      sourceForShare(undefined);
      seed(undefined);
    }
    setRailCollapsed(useLayout && (session?.railCollapsed ?? false));
    override({ rail: false, right: false });
    setTaskSidebar(!useLayout || (session?.taskSidebar ?? true));
    setQuickAddRequested(0);
    changeTaskView(session?.taskView ?? inboxView());
    notePosition.current = null;
    tabsRef.current.lastNoteTab = useTabs ? (session?.lastNoteTab ?? null) : null;
    updateShortcuts({ favorites: session?.favorites ?? [], recent: session?.recent ?? [] }, false);
    const restored = !useTabs
      ? []
      : useLayout
        ? [...(session?.tabs ?? [])]
        : mergePaneTabs(session?.tabs ?? [], groups, workspacePaths(next.entries));
    for (const tab of restored) {
      if (tab.kind === 'home') nextTab.current = Math.max(nextTab.current, Number(tab.id.slice(5)));
    }
    let selected = restored.find((tab) => tab.id === session?.active) ?? restored[0];
    let note: Note | null = null;
    while (selected?.kind === 'document') {
      const path = selected.path;
      note = await hostPlatform.vault.read(path).catch(() => null);
      if (note) break;
      // 文件可能在枚举后、读取前被移动，依次尝试剩余标签。
      restored.splice(restored.indexOf(selected), 1);
      selected = restored[0];
    }
    if (!selected) {
      selected = newHome();
      restored.push(selected);
    }

    setMode(session?.mode ?? '即时预览');
    setPanels(useLayout && session?.panels ? session.panels : { left: true, right: true });
    applyTabs(restored, selected.id);
    if (selected.kind === 'document' && note) acceptNote(selected.path, note);
    else updateDraft(null);
    updateWorkspace(next);
    await panes.restore(
      next,
      useLayout
        ? { ...stored, groups: useTabs ? groups : [] }
        : { root: next.root, groups: [], reverse: false, ratio: 50 },
    );
    deferRecovery(false);
    showRecovery(false);
    await refreshDrafts(next.root);
    void refreshIndex(next.root).catch(() => {});
  }

  async function allowCloseWithLayout(discard = false) {
    if (!(await panes.save())) return;
    if (discard && draftRef.current) auto.forget(String(draftRef.current.editorKey));
    await auto.settled();
    if (!discard && !(await sync.beforeExit.current())) return;
    await rememberWorkspace();
    await themeWriter.flush();
    hostPlatform.shell.allowClose();
  }
  function closeLibrary(remove: boolean) {
    const current = workspaceRef.current;
    if (!current?.jobId) return;
    void run(async () => {
      if (!(await save())) return;
      if (!(await rememberWorkspace())) throw Error('工作区保存失败，已保留当前笔记库。');
      await hostPlatform.workspace.closeLibrary(current.jobId!, remove);
      workspaceRef.current = null;
      await themeWriter.flush();
      window.dispatchEvent(new Event('library-closed'));
    });
  }
  useEffect(() => onFileRequest(() => wakeFile(true)), []);
  useEffect(() => {
    if (busy || busyRef.current) return;
    if (pendingPath) {
      setPendingPath(null);
      if (workspace?.root === pendingPath.root) void open(pendingPath.path, undefined, undefined, true);
      return;
    }
    if (filePending) {
      wakeFile(false);
      chooseVault(undefined, undefined, undefined, false, true);
    }
  }, [filePending, pendingPath, busy, workspace?.root]);

  function chooseVault(
    target?: string,
    remote?: string,
    create?: { name: string; sample: boolean },
    setup = false,
    associated = false,
  ) {
    void run(async () => {
      if (!(await save())) return;
      const layoutSaved = await rememberWorkspace();
      setMessage('正在打开笔记库…');
      // The native queue pops before validating a path. Continue with the other
      // requests even if one file disappeared or was rejected.
      const file = associated
        ? await takeFileRequest().finally(async () => {
            if (await hasFileRequest().catch(() => false)) wakeFile(true);
          })
        : null;
      if (file) setPendingPath({ root: file.root, path: file.path });
      const next = associated
        ? file?.workspace
        : remote
          ? await hostPlatform.sync.cloneVault(remote)
          : target
            ? await hostPlatform.workspace.openRecent(target)
            : await hostPlatform.workspace.choose(create);
      setMessage('');
      if (next) {
        setCloneURL(undefined);
        nameLibrary(undefined);
        setFileAction(null);
        setCreateAs(null);
      }
      if (!layoutSaved) setMessage('上一个笔记库的工作区布局未保存。');
      if (!next) return;
      updateDraft(null);
      setSaveState('idle');
      setSearchTag(null);
      setIndex(null);
      setGraph(null);
      setGitState(null);
      setGitNotice('');
      setGitDiff(null);
      setGitHistory(null);
      setHistoryVersion(null);
      setLeftView('files');
      setBacklinks([]);
      await restoreWorkspace(next);
      selectRemote(false);
      configure(false);
      startSyncPage(undefined);
      if (setup) {
        startSyncPage('同步');
        configure(true);
      }
    });
  }

  function showVersions(file = draftRef.current?.path) {
    if (!file) return;
    window.focus();
    versionFor(file);
    historyVisible(true);
  }
  return { restoreWorkspace, allowCloseWithLayout, rememberWorkspace, showVersions, chooseVault, closeLibrary };
}
export type WorkspaceModel = ReturnType<typeof useWorkspace>;
