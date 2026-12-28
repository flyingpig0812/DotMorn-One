import { platform as hostPlatform } from '../../../platform/index.ts';
import { useVaultSync } from '../sync/use-vault-sync.tsx';
import { usePanes } from '../tabs/Panes.tsx';
import { saveReason } from '../../../shared/drafts.ts';
import { useAutoSave } from './useAutoSave.ts';
import type { Editing } from './auto-save.ts';
import { flushSync } from 'react-dom';
import { useEffect } from 'react';
import type { Workspace } from '../../../shared/contracts.ts';
import { lockEditor } from './EditorEntry.tsx';
import { navigationTrace } from '../workspace/navigation.ts';
import { describe } from '../../../shared/errors.ts';
import { Draft } from '../workspace/workbenchModel.ts';
import type { DraftStateModel } from './useDraftState.ts';
import type { LibraryUiModel } from '../workspace/useLibraryUi.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { IndexRefreshModel } from '../background/useIndexRefresh.ts';

export function useDocumentSave(
  {
    draftStatePort,
    libraryUiPort,
    workspaceStatePort,
  }: { draftStatePort: DraftStateModel; libraryUiPort: LibraryUiModel; workspaceStatePort: WorkspaceStateModel },
  indexRefreshPort: IndexRefreshModel,
) {
  const {
    saveOptions,
    setMessage,
    view,
    busyRef,
    closePrompt,
    review,
    draft,
    draftRef,
    operation,
    setSaveState,
    setSaveError,
    setDraft,
    setBusy,
    queuedClose,
  } = draftStatePort;
  const { createAs, settings, startSyncPage, configure } = libraryUiPort;
  const { workspace, workspaceRef, setWorkspace } = workspaceStatePort;
  const { refreshIndex } = indexRefreshPort;
  const auto = useAutoSave(saveOptions, {
    docs: editingDocuments,
    warn: setMessage,
    view: (doc) =>
      doc.windowId === 'main'
        ? view.current
        : panes.page(doc.windowId)?.key === doc.key
          ? panes.editors.current.get(doc.windowId)
          : null,
    blocked: (commit) => busyRef.current || (commit && (closePrompt || createAs === 'copy')),
    save: backgroundSave,
  });
  const panes = usePanes(setMessage, auto);
  const sync = useVaultSync(
    workspace?.root || '',
    () =>
      editingDocuments()
        .filter((d) => d.dirty || d.conflict || d.recovered)
        .map((d) => d.path),
    () => busyRef.current || auto.pending || settings || review,
    (page) => {
      startSyncPage(page);
      configure(true);
    },
  );
  const independent = panes.active?.path !== draft?.path ? panes.active : undefined;
  const focusedNote = independent ?? draft;

  function editingDocuments(): Editing[] {
    const root = workspaceRef.current?.root;
    if (!root) return [];
    const rows: Editing[] = [];
    const d = draftRef.current;
    if (d)
      rows.push({
        key: String(d.editorKey),
        windowId: 'main',
        root,
        path: d.path,
        text: d.text,
        revision: d.baseline.revision,
        dirty: d.text !== d.baseline.text,
        conflict: d.conflict !== undefined,
        recovered: d.recovered,
        manualOnly: d.manualOnly,
      });
    if (panes.current.current.root === root)
      for (const g of panes.current.current.groups)
        for (const p of g.pages) {
          if (p.path === d?.path || /\.base$/i.test(p.path)) continue;
          rows.push({
            key: p.key,
            windowId: g.id,
            root,
            path: p.path,
            text: p.text,
            revision: p.baseline.revision,
            dirty: p.text !== p.baseline.text,
            conflict: !!p.conflict,
            recovered: p.recovered,
            manualOnly: p.manualOnly,
          });
        }
    return rows;
  }

  const editingPaths = JSON.stringify(
    editingDocuments()
      .filter((d) => d.dirty || d.conflict || d.recovered)
      .map((d) => d.path),
  );
  useEffect(() => {
    if (workspace?.root)
      void hostPlatform.integrations
        .reportEditing(workspace.root, JSON.parse(editingPaths))
        .catch(() => setMessage('无法更新编辑保护，请检查配置目录。'));
  }, [workspace?.root, editingPaths]);

  async function backgroundSave(doc: Editing): Promise<boolean> {
    if (workspaceRef.current?.root !== doc.root) return false;
    operation.current++;
    if (doc.windowId === 'main') {
      const d = draftRef.current;
      if (!d || String(d.editorKey) !== doc.key || d.path !== doc.path || d.text !== doc.text) return false;
      return save(false, true);
    }
    const page = panes.page(doc.windowId, doc.path);
    if (!page || page.key !== doc.key || page.text !== doc.text || page.path === draftRef.current?.path)
      return false;
    return panes.save(doc.windowId, doc.path, true);
  }

  function updateDraft(next: Draft | null) {
    const switched = draftRef.current?.editorKey !== next?.editorKey;
    if (switched) panes.jump.cancel();
    if (next && (switched || draftRef.current?.text !== next.text))
      navigationTrace('draft', { dirty: next.text !== next.baseline.text });
    draftRef.current = next;
    // 异步切页时，旧编辑器必须在恢复键盘输入之前卸载。
    if (switched || next?.text === next?.baseline.text) {
      setSaveState('idle');
      setSaveError('');
    }
    if (switched) flushSync(() => setDraft(next));
    else setDraft(next);
  }

  function updateWorkspace(next: Workspace | null) {
    if (workspaceRef.current?.root !== next?.root) panes.jump.cancel();
    workspaceRef.current = next;
    setWorkspace(next);
  }

  async function run(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    operation.current++;
    panes.editors.current.forEach((v) => lockEditor(v, true));
    lockEditor(view.current, true);
    setBusy(true);
    setMessage('');
    try {
      // 后台保存不锁住编辑器；手动保存、切库及文件操作先等正在写入的版本返回。
      if (auto.pending) await auto.settled();
      await action();
    } catch (error) {
      setMessage(describe(error));
    } finally {
      busyRef.current = false;
      panes.editors.current.forEach((v) => lockEditor(v, false));
      lockEditor(view.current, false);
      setBusy(false);
      if (queuedClose.current) {
        const request = queuedClose.current;
        queuedClose.current = null;
        setTimeout(request, 0);
      }
    }
  }

  async function save(all = true, automatic = false, explicit = false): Promise<boolean> {
    if (all && !(await panes.save(undefined, undefined, false, explicit))) return false;
    const current = draftRef.current;
    if (!current || current.text === current.baseline.text) return true;
    if (current.manualOnly && !explicit) {
      setMessage('已载入的内容尚未保存，请先用 Ctrl+S 确认，或另存副本。');
      return false;
    }
    if (current.conflict !== undefined) {
      setMessage('请先处理当前笔记的外部修改。');
      return false;
    }

    if (view.current?.composing || view.current?.contentDOM.dataset.composing === 'true') {
      if (!automatic) setMessage('请先完成输入法选词。');
      return false;
    }
    const root = workspaceRef.current?.root;
    if (!root) return false;
    setSaveError('');
    setSaveState('saving');
    try {
      const result = await hostPlatform.vault.save(
        current.path,
        current.text,
        current.baseline.revision,
        root,
        automatic,
      );
      const latest = draftRef.current;
      if (
        workspaceRef.current?.root !== root ||
        !latest ||
        latest.editorKey !== current.editorKey ||
        latest.path !== current.path
      )
        return false;
      if (result.ok) {
        if (latest.text === current.text) auto.saved(String(current.editorKey), current.text);
        updateDraft({
          ...latest,
          baseline: result.note,
          manualOnly: false,
          recovered: undefined,
          conflict: undefined,
        });
        setSaveState('idle');
        if (workspaceRef.current) void refreshIndex(workspaceRef.current.root).catch(() => {});
        return latest.text === current.text;
      }
      updateDraft({ ...latest, conflict: result.current });
      setSaveState('idle');
      return false;
    } catch (error) {
      if (workspaceRef.current?.root !== root || draftRef.current?.editorKey !== current.editorKey) return false;
      setSaveState('error');
      setSaveError(saveReason(error));
      if (!automatic) setMessage(saveReason(error));
      return false;
    }
  }
  return {
    updateDraft,
    updateWorkspace,
    run,
    save,
    independent,
    focusedNote,
    panes,
    auto,
    sync,
    editingDocuments,
  };
}
export type DocumentSaveModel = ReturnType<typeof useDocumentSave>;
