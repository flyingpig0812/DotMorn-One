import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { recoverBatch, type DraftRow, type DraftAction, type DraftInfo } from '../../../shared/drafts.ts';
import { describe } from '../../../shared/errors.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { LibraryUiModel } from '../workspace/useLibraryUi.ts';
import type { IndexRefreshModel } from '../background/useIndexRefresh.ts';

export function useDraftRecovery(
  {
    workspaceStatePort,
    draftStatePort,
    tabStatePort,
    libraryUiPort,
  }: {
    workspaceStatePort: WorkspaceStateModel;
    draftStatePort: DraftStateModel;
    tabStatePort: TabStateModel;
    libraryUiPort: LibraryUiModel;
  },
  {
    documentSavePort,
    documentTabsPort,
    indexRefreshPort,
  }: {
    documentSavePort: DocumentSaveModel;
    documentTabsPort: DocumentTabsModel;
    indexRefreshPort: IndexRefreshModel;
  },
) {
  const { workspaceRef } = workspaceStatePort;
  const { auto, run, panes, updateDraft } = documentSavePort;
  const { setRecovery, showRecovery, busyRef, draftRef, editorKey, setMessage } = draftStatePort;
  const { setDocument, acceptNote, updateEntries } = documentTabsPort;
  const { setMode } = tabStatePort;
  const { configure } = libraryUiPort;
  const { refreshIndex } = indexRefreshPort;
  async function refreshDrafts(root: string) {
    try {
      const result = await hostPlatform.history.listDrafts(root);
      if (workspaceRef.current?.root !== root) return;
      const active = auto.liveIds();
      setRecovery({ ...result, items: result.items.filter((item) => !active.has(item.documentId)) });
    } catch (error) {
      if (workspaceRef.current?.root === root)
        setRecovery({ items: [], damaged: 0, notice: tr('backup.cannotReadTheDraftsFolder') + ' ' + uiMessage(describe(error)) });
    }
  }

  function manageDrafts() {
    const root = workspaceRef.current?.root;
    if (root)
      void run(async () => {
        await refreshDrafts(root);
        showRecovery(true);
      });
  }

  async function applyRecovery(items: DraftInfo[], action: DraftAction | 'load', comparedRevision?: string) {
    const root = workspaceRef.current?.root;
    if (!root || busyRef.current || !items.length) throw Error('请稍后重试。');
    let rows: DraftRow[] = [];
    await run(async () => {
      rows = await recoverBatch(items, async (item) => {
        if (workspaceRef.current?.root !== root || auto.liveIds().has(item.documentId))
          throw Error('工作区或草稿已变化。');
        const current = draftRef.current;
        const peer = panes.owner(item.path)?.pages.find((p) => p.path === item.path);
        if (
          (action === 'load' || action === 'restore') &&
          ((current?.path === item.path &&
            (current.text !== current.baseline.text || current.conflict !== undefined)) ||
            (peer && (peer.text !== peer.baseline.text || peer.conflict)))
        )
          throw Error('该文件已有编辑内容，请先处理当前修改。');
        if (action === 'load') {
          const { disk, draft: stored } = await hostPlatform.history.readDraft(root, item);
          if (!disk || stored.trash || stored.receipt || disk.revision !== comparedRevision)
            throw Error('磁盘版本已变化，请重新比较或另存副本。');
          if (disk.text === stored.content) throw Error('草稿与磁盘一致，可直接放弃这条草稿。');
          const selection = { anchor: stored.anchor, head: stored.cursor };
          const recovered = { documentId: item.documentId, sequence: item.sequence };
          if (peer && current?.path !== item.path) {
            panes.update(
              peer,
              {
                key: crypto.randomUUID(),
                text: stored.content,
                baseline: disk,
                selection,
                recovered,
                mode: '即时预览',
                error: undefined,
                conflict: false,
                manualOnly: true,
              },
              true,
            );
            panes.locate(item.path);
          } else {
            if (current && current.text !== current.baseline.text) throw Error('请先保存当前编辑器中的笔记。');
            setDocument(item.path, disk);
            updateDraft({
              path: item.path,
              text: stored.content,
              baseline: disk,
              editorKey: ++editorKey.current,
              selection,
              recovered,
              manualOnly: true,
            });
            setMode('即时预览');
            panes.focus();
          }
          setRecovery((old) => ({ ...old, items: old.items.filter((d) => d.documentId !== item.documentId) }));
          showRecovery(false);
          configure(false);
          return { target: item.path, status: 'done' };
        }
        const outcome = await hostPlatform.history.resolveDraft(root, item, action);
        if (action === 'restore' && current?.path === outcome.target && outcome.status !== 'review') {
          // 文件写入已经成功。刷新失败单独提示，不把它变成可再次写入的失败。
          try {
            const disk = await hostPlatform.vault.read(outcome.target);
            if (disk && workspaceRef.current?.root === root && draftRef.current?.editorKey === current.editorKey)
              acceptNote(outcome.target, disk);
          } catch {
            setMessage('已写入，无法刷新当前编辑器，请重新打开文件。');
          }
        }
        return outcome;
      });
      if (action !== 'load' && workspaceRef.current?.root === root) {
        await refreshDrafts(root);
        if (
          rows.some((r) => r.status === 'done' || r.status === 'cleanup') &&
          (action === 'restore' || action === 'copy')
        ) {
          await refreshFiles(root).catch(() => {});
          await panes.refresh().catch(() => {});
        }
      }
    });
    if (action === 'load' && rows[0]?.status !== 'done') throw Error(rows[0]?.reason || '载入失败，请重试。');
    return rows;
  }

  function refreshFiles(root: string) {
    void refreshIndex(root).catch(() => {});
    return hostPlatform.vault.list().then(updateEntries);
  }
  return { refreshDrafts, refreshFiles, manageDrafts, applyRecovery };
}
export type DraftRecoveryModel = ReturnType<typeof useDraftRecovery>;
