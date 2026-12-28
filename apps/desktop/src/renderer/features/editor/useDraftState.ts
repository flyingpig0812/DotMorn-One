import { defaultSaves, type DraftList } from '../../../shared/drafts.ts';
import { useRef, useState } from 'react';
import type { EditorView } from 'codemirror';
import { useLocal } from '../../lib/local.ts';
import { Draft } from '../workspace/workbenchModel.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';

export function useDraftState(workspaceStatePort: WorkspaceStateModel) {
  const { workspace } = workspaceStatePort;
  const [onlyManual] = useLocal('task-only:' + workspace?.root, false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const view = useRef<EditorView | null>(null);
  const editorKey = useRef(0);
  const [busy, setBusy] = useState(true);
  const busyRef = useRef(true);
  const operation = useRef(0);
  const [saveError, setSaveError] = useState('');
  const queuedClose = useRef<(() => void) | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [saveOptions, setSaveOptions] = useState(defaultSaves);
  const [recovery, setRecovery] = useState<DraftList>({ items: [], damaged: 0 });
  const [review, showRecovery] = useState(false);
  const [later, deferRecovery] = useState(false);
  const [closePrompt, setClosePrompt] = useState(false);
  return {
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
    editorKey,
    setRecovery,
    showRecovery,
    deferRecovery,
    busy,
    setSaveOptions,
    setClosePrompt,
    saveState,
    onlyManual,
    saveError,
    message,
    later,
    recovery,
  };
}
export type DraftStateModel = ReturnType<typeof useDraftState>;
