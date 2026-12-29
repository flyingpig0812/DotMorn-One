import {displayLocale} from '../../../i18n/format.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { writeLocal } from '../../lib/local.ts';
import type { GitAction, WorkTab } from '../../../shared/workbench.ts';
import { isCanvas } from '../../../shared/format.ts';
import { describe } from '../../../shared/errors.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { GitStateModel } from './useGitState.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { IndexRefreshModel } from '../background/useIndexRefresh.ts';

export function useGitActions(
  {
    documentSavePort,
    documentTabsPort,
    indexRefreshPort,
  }: {
    documentSavePort: DocumentSaveModel;
    documentTabsPort: DocumentTabsModel;
    indexRefreshPort: IndexRefreshModel;
  },
  {
    gitStatePort,
    workspaceStatePort,
    draftStatePort,
    tabStatePort,
  }: {
    gitStatePort: GitStateModel;
    workspaceStatePort: WorkspaceStateModel;
    draftStatePort: DraftStateModel;
    tabStatePort: TabStateModel;
  },
) {
  const { run, save, panes, updateDraft } = documentSavePort;
  const {
    setGitNotice,
    setGitState,
    gitState,
    setGitConflict,
    gitConflict,
    setHistoryVersion,
    setGitHistory,
    gitHistory,
    historyVersion,
  } = gitStatePort;
  const { workspaceRef } = workspaceStatePort;
  const { updateEntries, applyTabs, acceptNote, newHome } = documentTabsPort;
  const { draftRef, setMessage, editorKey, setSaveState } = draftStatePort;
  const { tabsRef, mode, setMode } = tabStatePort;
  const { refreshIndex } = indexRefreshPort;
  function refreshGit() {
    void run(async () => {
      setGitNotice('');
      try {
        setGitState(await hostPlatform.sync.gitState());
      } catch (error) {
        setGitNotice(describe(error));
      }
    });
  }

  function gitAction(action: GitAction, value?: string) {
    void run(async () => {
      if (!(await save())) return;
      setGitNotice('正在执行 Git 操作…');
      try {
        const state = await hostPlatform.sync.gitAct(action, value);
        setGitState(state);
        const notice = state.syncMessage || '操作完成。';
        if (action === 'sync')
          writeLocal('last-sync:' + workspaceRef.current?.root, new Date().toLocaleString(displayLocale()) + ' · ' + notice);
        setGitNotice(notice);
      } catch (error) {
        setGitNotice(describe(error));
        if (action === 'sync')
          writeLocal(
            'last-sync:' + workspaceRef.current?.root,
            new Date().toLocaleString(displayLocale()) + ' · ' + describe(error),
          );
        setGitState(await hostPlatform.sync.gitState().catch(() => null));
      }
      updateEntries(await hostPlatform.vault.list());
    });
  }

  function openGitConflict(path: string) {
    const current = draftRef.current;
    const group = gitState?.conflictGroups.find((item) => item.paths.includes(path));
    if (current && group?.paths.includes(current.path) && current.text !== current.baseline.text) {
      setMessage('当前编辑器还有未保存内容，请先保存或处理后再解决 Git 冲突。');
      return;
    }
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root) throw new Error('请先打开笔记库。');
      if (!(await panes.save())) return;
      setGitConflict(await hostPlatform.sync.gitConflict(root, path));
    });
  }

  function resolveGitConflict(text: string | null, targetPath: string | null, bothPath?: string) {
    const conflict = gitConflict;
    const root = workspaceRef.current?.root;
    if (!conflict || !root) return;
    void run(async () => {
      setGitNotice('正在保存合并结果并暂存冲突组…');
      const result = await hostPlatform.sync.gitResolveConflict(root, {
        path: conflict.path,
        bothPath,
        confirmDelete: text === null,
        fingerprint: conflict.fingerprint,
        targetPath,
        revisions: Object.fromEntries(
          conflict.paths.map((item) => [item, conflict.current[item]?.revision ?? null]),
        ),
        text,
      });
      const activeTab = tabsRef.current.tabs.find((tab) => tab.id === tabsRef.current.active);
      const activeAffected =
        ((activeTab?.kind === 'document' || activeTab?.kind === 'base') &&
          conflict.paths.includes(activeTab.path)) ||
        conflict.paths.includes(draftRef.current?.path ?? '');
      const retained = tabsRef.current.tabs.filter((tab) => !('path' in tab && conflict.paths.includes(tab.path)));
      if (activeAffected && result.note && targetPath && /\.base$/i.test(targetPath)) {
        const tab: WorkTab = { kind: 'base', id: 'tab:' + crypto.randomUUID(), path: targetPath };
        applyTabs([...retained, tab], tab.id);
        updateDraft(null);
      } else if (activeAffected && result.note && targetPath) {
        const tab = { id: 'tab:' + crypto.randomUUID(), kind: 'document' as const, path: targetPath };
        applyTabs([...retained.filter((item) => item.id !== tab.id), tab], tab.id);
        acceptNote(targetPath, result.note);
      } else if (activeAffected) {
        const home = newHome();
        applyTabs([...retained, home], home.id);
        updateDraft(null);
      } else if (!retained.some((tab) => tab.id === tabsRef.current.active)) {
        const next = retained[0] ?? newHome();
        applyTabs([...retained.filter((tab) => tab.id !== next.id), next], next.id);
      } else {
        applyTabs(retained, tabsRef.current.active);
      }
      setGitConflict(null);
      setGitState(result.state);
      setGitNotice('合并结果已保存，并已暂存冲突组。');
      updateEntries(await hostPlatform.vault.list());
      void refreshIndex(root).catch(() => {});
    });
  }

  function showGitHistory(file = draftRef.current?.path) {
    if (file !== draftRef.current?.path) window.focus();
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || !file || isCanvas(file)) return;
      const history = await hostPlatform.sync.gitHistory(root, file);
      setHistoryVersion(null);
      setGitHistory({ file, history });
    });
  }

  function compareGitHistory(commit: string) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || !gitHistory) return;
      setHistoryVersion(null);
      setHistoryVersion(await hostPlatform.sync.gitHistoryVersion(root, gitHistory.file, commit));
    });
  }

  function loadGitHistory() {
    void run(async () => {
      const aux =
        gitHistory && gitHistory.file !== draftRef.current?.path
          ? panes.owner(gitHistory.file)?.pages.find((t) => t.path === gitHistory.file)
          : undefined;
      const current = aux ?? draftRef.current;
      if (!current || current.path !== gitHistory?.file || !historyVersion) return;
      if (
        (aux ? aux.conflict : draftRef.current?.conflict !== undefined) ||
        current.text !== current.baseline.text
      ) {
        throw new Error('请先处理当前笔记的未保存内容或外部修改。');
      }
      const disk = await hostPlatform.vault.read(current.path);
      if (!disk || disk.revision !== historyVersion.current.revision) {
        throw new Error('磁盘上的笔记自比较后已变化，请重新比较。');
      }
      if (aux) {
        panes.update(aux, {
          baseline: disk,
          text: historyVersion.text,
          manualOnly: true,
          recovered: undefined,
          selection: undefined,
          key: crypto.randomUUID(),
          mode: '即时预览',
          error: undefined,
        });
        panes.locate(aux.path);
      } else {
        updateDraft({
          ...draftRef.current!,
          baseline: disk,
          text: historyVersion.text,
          manualOnly: true,
          recovered: undefined,
          selection: undefined,
          resume: undefined,
          editorKey: ++editorKey.current,
        });
        setSaveState('idle');
        if (mode === '阅读') setMode('即时预览');
      }
      setGitHistory(null);
      setHistoryVersion(null);
    });
  }
  return {
    compareGitHistory,
    loadGitHistory,
    resolveGitConflict,
    showGitHistory,
    refreshGit,
    gitAction,
    openGitConflict,
  };
}
export type GitActionsModel = ReturnType<typeof useGitActions>;
