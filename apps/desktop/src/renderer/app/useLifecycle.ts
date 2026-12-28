import { platform as hostPlatform } from '../../platform/index.ts';
import { defaultSaves } from '../../shared/drafts.ts';
import { useEffect } from 'react';
import { lockEditor } from '../features/editor/EditorEntry.tsx';
import { describe } from '../../shared/errors.ts';
import type { DraftStateModel } from '../features/editor/useDraftState.ts';
import type { WorkspaceModel } from '../features/workspace/useWorkspace.ts';
import type { WorkspaceStateModel } from '../features/workspace/useWorkspaceState.ts';
import type { DocumentSaveModel } from '../features/editor/useDocumentSave.ts';
import type { DocumentTabsModel } from '../features/tabs/useDocumentTabs.ts';
import type { IndexRefreshModel } from '../features/background/useIndexRefresh.ts';

export function useLifecycle(
  {
    draftStatePort,
    workspaceStatePort,
  }: { draftStatePort: DraftStateModel; workspaceStatePort: WorkspaceStateModel },
  workspacePort: WorkspaceModel,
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
  const { setSaveOptions, setMessage, busyRef, view, setBusy, queuedClose, draftRef, operation, setClosePrompt } =
    draftStatePort;
  const { restoreWorkspace, allowCloseWithLayout } = workspacePort;
  const { workspaceRef } = workspaceStatePort;
  const { auto, panes, updateDraft, run } = documentSavePort;
  const { updateEntries, acceptNote } = documentTabsPort;
  const { refreshIndex } = indexRefreshPort;
  useEffect(() => {
    performance.mark('dotmorn:shell');
    // Restoration in Rust has already started. Fetch both results in parallel,
    // but install the save policy before opening the restored editor.
    const savePolicy = hostPlatform.history
      .getSaveSettings()
      .then(setSaveOptions)
      .catch((error) => {
        setSaveOptions({ ...defaultSaves, automatic: false });
        setMessage(describe(error));
      });
    Promise.all([savePolicy, hostPlatform.workspace.restore()])
      .then(([, next]) => {
        if (next) return restoreWorkspace(next, 'startup');
      })
      .catch((error) => setMessage(describe(error)))
      .finally(() => {
        busyRef.current = false;
        lockEditor(view.current, false);
        setBusy(false);
        performance.mark('dotmorn:restored');
        const pending = queuedClose.current;
        queuedClose.current = null;
        pending?.();
      });

    let checking = false;
    let cancelled = false;
    // 轮询可同时覆盖普通编辑器直接写入和通过临时文件替换原文件两种行为。
    const refreshDisk = async (force = false) => {
      const library = workspaceRef.current;
      if (!library || checking || busyRef.current || auto.pending) return;
      checking = true;
      try {
        const current = draftRef.current;
        const startedAt = operation.current;
        const sweep = force && !library.jobId;
        if (force && library.jobId)
          void hostPlatform.library.background(library.jobId, Number.MAX_SAFE_INTEGER, '唤醒').catch(() => {});
        const [entries, note] = await Promise.all([
          sweep ? hostPlatform.vault.list() : Promise.resolve(null),
          current ? hostPlatform.vault.read(current.path) : Promise.resolve(null),
        ]);
        if (
          cancelled ||
          busyRef.current ||
          operation.current !== startedAt ||
          workspaceRef.current?.root !== library.root
        )
          return;
        if (entries) updateEntries(entries);
        void panes.refresh();
        void refreshIndex(library.root).catch(() => {});
        const latest = draftRef.current;
        if (
          !current ||
          !latest ||
          latest.path !== current.path ||
          latest.editorKey !== current.editorKey ||
          latest.baseline !== current.baseline
        )
          return;
        if (note?.revision === latest.baseline.revision) {
          if (latest.conflict !== undefined) updateDraft({ ...latest, conflict: undefined });
          return;
        }
        if (note && latest.text === latest.baseline.text && latest.conflict === undefined) {
          acceptNote(latest.path, note);
          return;
        }
        if (note?.revision !== latest.conflict?.revision || latest.conflict === undefined) {
          updateDraft({ ...latest, conflict: note });
        }
      } catch (error) {
        if (!cancelled && !busyRef.current && workspaceRef.current?.root === library.root) {
          setMessage(describe(error));
        }
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(() => void refreshDisk(), 1700);
    const resume = hostPlatform.shell.onSystemResume(() => {
      void auto.settled().then(() => {
        if (!cancelled) void refreshDisk(true);
      });
    });
    const requestClose = () => {
      if (cancelled) return;
      if (busyRef.current) {
        queuedClose.current = requestClose;
        return;
      }
      if (view.current?.composing || view.current?.contentDOM.dataset.composing === 'true') {
        setMessage('请先完成输入法选词，再关闭窗口。');
        return;
      }
      const current = draftRef.current;
      if (!current || current.text === current.baseline.text) void run(allowCloseWithLayout);
      else setClosePrompt(true);
    };
    const unlisten = hostPlatform.shell.onCloseRequested(requestClose);
    return () => {
      cancelled = true;
      clearInterval(timer);
      unlisten();
      resume();
    };
  }, []);
}
