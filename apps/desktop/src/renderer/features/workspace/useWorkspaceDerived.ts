import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { visibleFiles } from '../files/TreeTools.tsx';
import { isTemplate, noteChoices, wikiResolver } from '../../../shared/knowledge.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { WorkspaceStateModel } from './useWorkspaceState.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';

export function useWorkspaceDerived(
  {
    draftStatePort,
    workspaceStatePort,
  }: { draftStatePort: DraftStateModel; workspaceStatePort: WorkspaceStateModel },
  documentSavePort: DocumentSaveModel,
) {
  const { draft } = draftStatePort;
  const { workspace } = workspaceStatePort;
  const { independent, focusedNote } = documentSavePort;
  const deferredDraft = useDeferredValue(draft);
  const displayText = deferredDraft?.path === draft?.path ? (deferredDraft?.text ?? '') : (draft?.text ?? '');
  const visible = useMemo(() => visibleFiles(workspace?.entries ?? []), [workspace?.entries]);
  const choices = useMemo(() => noteChoices(visible), [visible]);
  const notes = useMemo(() => choices.filter((choice) => !isTemplate(choice.path)), [choices]);
  const templates = useMemo(() => choices.filter((choice) => isTemplate(choice.path)), [choices]);
  const resolveWiki = useMemo(() => wikiResolver(notes), [notes]);
  // 超长笔记的统计与大纲待输入暂停后刷新，编辑和本地保存始终使用当前原文。
  const statsText = independent?.text ?? displayText;
  const [snapshot, sample] = useState<{ key: string; text: string }>();
  const key = JSON.stringify([workspace?.root, focusedNote?.path]);
  useEffect(() => {
    if (statsText.length < 131072) {
      sample(undefined);
      return;
    }
    const timer = setTimeout(() => sample({ key, text: statsText }), 420);
    return () => clearTimeout(timer);
  }, [statsText, key]);
  const reportText = statsText.length < 131072 ? statsText : snapshot?.key === key ? snapshot.text : '';
  return { visible, choices, templates, resolveWiki, reportText, notes, statsText, displayText };
}
export type WorkspaceDerivedModel = ReturnType<typeof useWorkspaceDerived>;
