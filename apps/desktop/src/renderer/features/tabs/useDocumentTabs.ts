import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import type { Entry, Note } from '../../../shared/contracts.ts';
import type { WorkTab } from '../../../shared/workbench.ts';
import { describe } from '../../../shared/errors.ts';
import type { KnowledgeStateModel } from '../knowledge/useKnowledgeState.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { TabStateModel } from './useTabState.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';

export function useDocumentTabs(
  {
    knowledgeStatePort,
    workspaceStatePort,
    tabStatePort,
    draftStatePort,
  }: {
    knowledgeStatePort: KnowledgeStateModel;
    workspaceStatePort: WorkspaceStateModel;
    tabStatePort: TabStateModel;
    draftStatePort: DraftStateModel;
  },
  documentSavePort: DocumentSaveModel,
) {
  const { shortcutsRef, setShortcuts } = knowledgeStatePort;
  const { workspaceRef } = workspaceStatePort;
  const { tabsRef, layoutRef, setTabs, setActive, nextTab, notePosition } = tabStatePort;
  const { setMessage, editorKey, setSaveState } = draftStatePort;
  const { updateDraft, updateWorkspace, run, save } = documentSavePort;
  function updateShortcuts(next: { favorites: string[]; recent: string[] }, persist = true) {
    const normalized = {
      favorites: [...new Set(next.favorites)].slice(0, 100),
      recent: [...new Set(next.recent)].slice(0, 20),
    };
    if (JSON.stringify(shortcutsRef.current) === JSON.stringify(normalized)) return;
    shortcutsRef.current = normalized;
    setShortcuts(normalized);
    const root = workspaceRef.current?.root;
    if (persist && root) {
      void hostPlatform.workspace
        .saveSession(root, { ...tabsRef.current, ...layoutRef.current, ...normalized })
        .catch((error) => setMessage(tr('navigation.couldNotSaveQuickAccess') + ' ' + uiMessage(describe(error))));
    }
  }

  function toggleFavorite(path: string) {
    if (!/\.(md|canvas)$/iu.test(path)) return;
    const current = shortcutsRef.current;
    const favorites = current.favorites.includes(path)
      ? current.favorites.filter((item) => item !== path)
      : [path, ...current.favorites].slice(0, 100);
    updateShortcuts({ ...current, favorites });
  }

  function recordRecent(path: string) {
    if (!/\.(md|canvas)$/iu.test(path)) return;
    const current = shortcutsRef.current;
    updateShortcuts({
      ...current,
      recent: [path, ...current.recent.filter((item) => item !== path)].slice(0, 20),
    });
  }

  function applyTabs(next: WorkTab[], activeId: string) {
    // 任务入口沿用旧会话中的 tasks 标识，仅在任务工作区激活时保留。
    const inTasks = activeId === 'tasks';
    const visible = inTasks ? next : next.filter((tab) => tab.kind !== 'tasks');
    const lastNoteTab = inTasks
      ? ((
          visible.find((tab) => tab.id === tabsRef.current.lastNoteTab && tab.kind !== 'tasks') ??
          visible.find((tab) => tab.kind !== 'tasks')
        )?.id ?? null)
      : activeId;
    tabsRef.current = { tabs: visible, active: activeId, lastNoteTab };
    setTabs(visible);
    setActive(activeId);
  }

  function showTab(tab: WorkTab, replaceHome: boolean, list = tabsRef.current.tabs) {
    const existing = list.findIndex((item) =>
      'path' in tab && 'path' in item ? item.path === tab.path : item.id === tab.id,
    );
    if (existing >= 0 && 'path' in tab) tab = list[existing];
    const previous = tabsRef.current;
    const current = list.findIndex(
      (item) => item.id === (previous.active === 'tasks' ? previous.lastNoteTab : previous.active),
    );
    const position = existing >= 0 ? existing : replaceHome && list[current]?.kind === 'home' ? current : -1;
    const next = [...list];
    if (position === -1) next.push(tab);
    else next[position] = tab;
    applyTabs(next, tab.id);
  }

  function newHome(): WorkTab {
    return { id: 'home:' + ++nextTab.current, kind: 'home' };
  }

  function setDocument(path: string, note: Note, replaceHome = true) {
    showTab({ id: 'tab:' + crypto.randomUUID(), kind: 'document', path }, replaceHome);
    acceptNote(path, note);
    recordRecent(path);
  }

  function acceptNote(path: string, note: Note) {
    const previous = notePosition.current;
    notePosition.current = null;
    // 勾选笔记待办也会改变源文件。旧撤销栈只能用于完全相同的文件版本。
    const resume = previous?.path === path && previous.revision === note.revision ? previous.state : undefined;
    updateDraft({ path, baseline: note, text: note.text, editorKey: ++editorKey.current, resume });
    setSaveState('idle');
  }

  function updateEntries(entries: Entry[]) {
    const current = workspaceRef.current;
    // Batches can append children to a shared folder. The new root list is
    // the snapshot boundary, even when the descendants compare as equal.
    if (current && current.entries !== entries) updateWorkspace({ ...current, entries });
    const shortcuts = shortcutsRef.current;
    if (!shortcuts.favorites.length && !shortcuts.recent.length) return;
    const pending = new Set([...shortcuts.favorites, ...shortcuts.recent]);
    const collect = (items: Entry[]) => {
      for (const item of items) {
        if (!pending.size) break;
        if (item.children) collect(item.children);
        else if (pending.has(item.path)) pending.delete(item.path);
      }
    };
    collect(entries);
    if (!pending.size) return;
    const favorites = shortcuts.favorites.filter((item) => !pending.has(item));
    const recent = shortcuts.recent.filter((item) => !pending.has(item));
    if (favorites.length !== shortcuts.favorites.length || recent.length !== shortcuts.recent.length) {
      updateShortcuts({ favorites, recent });
    }
  }

  function addTab() {
    void run(async () => {
      if (!(await save())) return;
      showTab(newHome(), false);
      updateDraft(null);
    });
  }
  return {
    updateEntries,
    showTab,
    setDocument,
    applyTabs,
    newHome,
    acceptNote,
    updateShortcuts,
    addTab,
    toggleFavorite,
  };
}
export type DocumentTabsModel = ReturnType<typeof useDocumentTabs>;
