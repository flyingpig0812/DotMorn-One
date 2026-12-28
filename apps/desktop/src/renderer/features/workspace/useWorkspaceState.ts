import { useRef, useState } from 'react';
import type { IndexState, Workspace } from '../../../shared/contracts.ts';

export function useWorkspaceState() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const workspaceRef = useRef<Workspace | null>(null);
  const [index, setIndex] = useState<IndexState | null>(null);
  const [filePending, wakeFile] = useState(false);
  const [pendingPath, setPendingPath] = useState<{ root: string; path: string } | null>(null);
  return {
    workspace,
    workspaceRef,
    setIndex,
    setWorkspace,
    wakeFile,
    pendingPath,
    setPendingPath,
    filePending,
    index,
  };
}
export type WorkspaceStateModel = ReturnType<typeof useWorkspaceState>;
