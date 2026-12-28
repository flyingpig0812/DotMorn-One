import { platform as hostPlatform } from '../../../platform/index.ts';
import { useRef } from 'react';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';

export function useIndexRefresh({ workspaceStatePort }: { workspaceStatePort: WorkspaceStateModel }) {
  const { workspaceRef, setIndex } = workspaceStatePort;
  const refreshSequence = useRef(0);
  async function refreshIndex(root: string) {
    const seq = ++refreshSequence.current;
    const next = await hostPlatform.library.indexState();
    if (seq !== refreshSequence.current || next.root !== root || workspaceRef.current?.root !== root) return;
    setIndex((old) =>
      old?.root === root &&
      old.revision === next.revision &&
      old.indexing === next.indexing &&
      old.skipped === next.skipped &&
      old.inboxTaskCount === next.inboxTaskCount &&
      old.activeTaskCount === next.activeTaskCount
        ? old
        : next,
    );
  }
  return { refreshIndex };
}
export type IndexRefreshModel = ReturnType<typeof useIndexRefresh>;
