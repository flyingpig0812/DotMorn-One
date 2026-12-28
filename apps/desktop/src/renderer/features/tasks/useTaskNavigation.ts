import type { TaskDeadlineFilter } from '../../../shared/contracts.ts';
import { captureEditor } from '../editor/EditorEntry.tsx';
import { taskView, type TaskView } from '../../../shared/task-view.ts';
import type { TaskStateModel } from './useTaskState.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { LibraryUiModel } from '../workspace/useLibraryUi.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { KnowledgeStateModel } from '../knowledge/useKnowledgeState.ts';

export function useTaskNavigation(
  {
    taskStatePort,
    draftStatePort,
    tabStatePort,
    libraryUiPort,
    knowledgeStatePort,
  }: {
    taskStatePort: TaskStateModel;
    draftStatePort: DraftStateModel;
    tabStatePort: TabStateModel;
    libraryUiPort: LibraryUiModel;
    knowledgeStatePort: KnowledgeStateModel;
  },
  {
    documentSavePort,
    documentTabsPort,
  }: { documentSavePort: DocumentSaveModel; documentTabsPort: DocumentTabsModel },
) {
  const { taskPosition, setTaskFilters, setQuickAddRequested, setTaskSidebar } = taskStatePort;
  const { run, save, updateDraft } = documentSavePort;
  const { view, draftRef } = draftStatePort;
  const { notePosition, tabsRef, setPanels } = tabStatePort;
  const { seed, setCreateAs } = libraryUiPort;
  const { showTab } = documentTabsPort;
  const { setLeftView } = knowledgeStatePort;
  function changeTaskView(next: TaskView) {
    taskPosition.current = { scroll: 0, limit: 0 };
    setTaskFilters(next);
  }

  function openTasks(filter: TaskDeadlineFilter | null = null, quickAdd = false, initial?: string) {
    void run(async () => {
      if (!(await save())) return;
      const editor = view.current;
      const note = draftRef.current;
      if (editor && note) {
        notePosition.current = { path: note.path, revision: note.baseline.revision, state: captureEditor(editor) };
      }
      if (filter) changeTaskView(taskView({ filter }));
      if (quickAdd) {
        seed(initial);
        setQuickAddRequested((count) => count + 1);
      }
      setCreateAs(null);
      showTab({ id: 'tasks', kind: 'tasks' }, false);
      updateDraft(null);
    });
  }

  function showSide(side: 'files' | 'tags' | 'shortcuts') {
    if (tabsRef.current.active === 'tasks') {
      setTaskSidebar(true);
    } else {
      setLeftView(side);
      setPanels((old) => ({ ...old, left: true }));
    }
  }
  return { openTasks, showSide, changeTaskView };
}
export type TaskNavigationModel = ReturnType<typeof useTaskNavigation>;
