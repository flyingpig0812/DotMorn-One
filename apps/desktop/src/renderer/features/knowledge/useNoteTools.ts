import { platform as hostPlatform } from '../../../platform/index.ts';
import type { NotePropertyChange } from '../../../shared/contracts.ts';
import { expandTemplate } from '../../../shared/knowledge.ts';
import { isCanvas } from '../../../shared/format.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { IndexRefreshModel } from '../background/useIndexRefresh.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { WorkspaceDerivedModel } from '../workspace/useWorkspaceDerived.ts';
import type { FileActionsModel } from '../files/useFileActions.ts';

export function useNoteTools(
  {
    documentSavePort,
    documentTabsPort,
    indexRefreshPort,
    workspaceDerivedPort,
  }: {
    documentSavePort: DocumentSaveModel;
    documentTabsPort: DocumentTabsModel;
    indexRefreshPort: IndexRefreshModel;
    workspaceDerivedPort: WorkspaceDerivedModel;
  },
  {
    workspaceStatePort,
    tabStatePort,
    draftStatePort,
  }: { workspaceStatePort: WorkspaceStateModel; tabStatePort: TabStateModel; draftStatePort: DraftStateModel },
  fileActionsPort: FileActionsModel,
) {
  const { run, save, updateDraft } = documentSavePort;
  const { showTab, setDocument, updateEntries } = documentTabsPort;
  const { workspaceRef } = workspaceStatePort;
  const { tabsRef } = tabStatePort;
  const { refreshIndex } = indexRefreshPort;
  const { draftRef } = draftStatePort;
  const { choices, templates } = workspaceDerivedPort;
  const { showCreate } = fileActionsPort;
  function openProperties() {
    void run(async () => {
      if (!(await save())) return;
      showTab({ id: 'properties', kind: 'properties' }, true);
      updateDraft(null);
    });
  }

  function openBrokenLinks() {
    void run(async () => {
      if (!(await save())) return;
      showTab({ id: 'broken-links', kind: 'broken-links' }, true);
      updateDraft(null);
    });
  }

  async function saveProperty(change: Omit<NotePropertyChange, 'root'>, root: string, tabId: string) {
    let applied: boolean | null = null;
    await run(async () => {
      if (workspaceRef.current?.root !== root || tabsRef.current.active !== tabId) return;
      applied = await hostPlatform.knowledge.setNoteProperty({ ...change, root });
      await refreshIndex(root);
    });
    return applied;
  }

  function openGraph() {
    void run(async () => {
      if (!(await save())) return;
      const activeTab = tabsRef.current.tabs.find((item) => item.id === tabsRef.current.active);
      const path = draftRef.current?.path;
      const focus = path && !isCanvas(path) ? path : activeTab?.kind === 'graph' ? activeTab.focus : null;
      showTab({ id: 'graph', kind: 'graph', focus }, true);
      updateDraft(null);
    });
  }

  function daily() {
    const today = 'Daily/' + expandTemplate('{{date}}', '') + '.md';
    if (choices.some((item) => item.path.toLowerCase() === today.toLowerCase()) || !templates.length) {
      void run(async () => {
        if (!(await save())) return;
        const item = await hostPlatform.vault.today();
        if (draftRef.current?.path !== item.path) setDocument(item.path, item.note);
        updateEntries(await hostPlatform.vault.list());
      });
      return;
    }
    showCreate('daily');
  }
  return { daily, openGraph, openProperties, openBrokenLinks, saveProperty };
}
export type NoteToolsModel = ReturnType<typeof useNoteTools>;
