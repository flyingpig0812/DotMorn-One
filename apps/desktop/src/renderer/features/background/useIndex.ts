import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect } from 'react';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { IndexRefreshModel } from './useIndexRefresh.ts';

export function useIndex(
  { workspaceStatePort }: { workspaceStatePort: WorkspaceStateModel },
  documentSavePort: DocumentSaveModel,
  documentTabsPort: DocumentTabsModel,
  indexRefreshPort: IndexRefreshModel,
) {
  const { workspace, workspaceRef } = workspaceStatePort;
  const { updateWorkspace } = documentSavePort;
  const { updateEntries } = documentTabsPort;
  const { refreshIndex } = indexRefreshPort;
  const jobId = workspace?.jobId;
  useEffect(() => {
    if (!jobId) return;
    let alive = true,
      version = 0,
      timer: number;
    async function poll() {
      let delay = 200;
      try {
        const snap = await hostPlatform.library.background(jobId!, version);
        const current = workspaceRef.current;
        if (!alive || !snap || !current || current.jobId !== jobId) return;
        if (snap.entries) {
          version = snap.job.version;
          if (snap.job.phase === '扫描目录') updateWorkspace({ ...current, entries: snap.entries });
          else updateEntries(snap.entries);
        }
        window.dispatchEvent(new CustomEvent('library-progress', { detail: snap.job }));
        if (snap.job.state !== '进行中') delay = 1200;
      } catch {
        delay = 2000;
      }
      if (alive) timer = window.setTimeout(poll, delay);
    }
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [jobId]);
  useEffect(
    () =>
      hostPlatform.library.onIndexChanged((root) => {
        if (workspaceRef.current?.root === root) void refreshIndex(root).catch(() => {});
      }),
    [],
  );
  return { jobId };
}
export type IndexModel = ReturnType<typeof useIndex>;
