import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect } from 'react';
import { isCanvas } from '../../../shared/format.ts';
import { describe } from '../../../shared/errors.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { TaskStateModel } from '../tasks/useTaskState.ts';
import type { WorkspaceStateModel } from './useWorkspaceState.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { LibraryUiModel } from './useLibraryUi.ts';
import type { TaskNavigationModel } from '../tasks/useTaskNavigation.ts';
import type { KnowledgeStateModel } from '../knowledge/useKnowledgeState.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';

export function useNotifications(
  {
    tabStatePort,
    taskStatePort,
    workspaceStatePort,
    draftStatePort,
    libraryUiPort,
    knowledgeStatePort,
  }: {
    tabStatePort: TabStateModel;
    taskStatePort: TaskStateModel;
    workspaceStatePort: WorkspaceStateModel;
    draftStatePort: DraftStateModel;
    libraryUiPort: LibraryUiModel;
    knowledgeStatePort: KnowledgeStateModel;
  },
  { taskNavigationPort }: { taskNavigationPort: TaskNavigationModel },
  { documentSavePort }: { documentSavePort: DocumentSaveModel },
) {
  const { tabs, active } = tabStatePort;
  const { taskReminder, pendingReminder, requestReminder, setTaskReminder } = taskStatePort;
  const { workspace, workspaceRef, index } = workspaceStatePort;
  const { busy, busyRef, closePrompt, setMessage } = draftStatePort;
  const { settings } = libraryUiPort;
  const { openTasks } = taskNavigationPort;
  const { setGraph, setBacklinks } = knowledgeStatePort;
  const { focusedNote } = documentSavePort;
  const activeTab = tabs.find((tab) => tab.id === active)!;
  const currentTaskReminder = taskReminder?.root === workspace?.root ? taskReminder : null;
  const reminderSummary = currentTaskReminder?.summary;

  // A notification can arrive while startup is restoring tabs or while a
  // manual save holds the editor lock. Do not lose it to run()'s busy guard.
  useEffect(() => {
    if (!pendingReminder) return;
    if (pendingReminder.root !== workspaceRef.current?.root) {
      requestReminder(undefined);
      return;
    }
    if (busy || busyRef.current || settings || closePrompt) return;
    requestReminder(undefined);
    openTasks(pendingReminder.filter);
  }, [pendingReminder, workspace?.root, busy, settings, closePrompt]);

  useEffect(() => {
    const root = workspace?.root;
    if (!root) return;
    let current = true;
    let receivedUpdate = false;
    const unlisten = hostPlatform.reminders.onTaskReminder((state) => {
      if (current && state.root === root) {
        receivedUpdate = true;
        setTaskReminder(state);
      }
    });
    const unlistenOpen = hostPlatform.reminders.onOpenTaskReminder((sourceRoot, filter) => {
      if (current && sourceRoot === root && workspaceRef.current?.root === root) {
        requestReminder({ root, filter });
      }
    });
    const unlistenQuickAdd = hostPlatform.reminders.onQuickAddTask(() => {
      if (current && workspaceRef.current?.root === root) {
        openTasks(null, true);
      }
    });
    hostPlatform.reminders
      .getTaskReminder(root)
      .then((state) => {
        if (current && !receivedUpdate) setTaskReminder(state);
      })
      .catch((error) => {
        if (current && workspaceRef.current?.root === root) setMessage(describe(error));
      });
    return () => {
      current = false;
      unlisten();
      unlistenOpen();
      unlistenQuickAdd();
    };
  }, [workspace?.root]);

  useEffect(() => {
    if (activeTab.kind !== 'graph' || !workspace) return;
    let relevant = true;
    hostPlatform.knowledge
      .graph()
      .then((data) => {
        if (relevant) setGraph(data);
      })
      .catch(() => {
        if (relevant) setMessage('无法读取关系图谱。');
      });
    return () => {
      relevant = false;
    };
  }, [activeTab.kind, workspace?.root, index?.revision]);

  useEffect(() => {
    const notePath = focusedNote?.path;
    if (!notePath || !workspace || isCanvas(notePath)) {
      setBacklinks([]);
      return;
    }
    let active = true;
    hostPlatform.knowledge
      .backlinks(notePath)
      .then((links) => {
        if (active) setBacklinks(links);
      })
      .catch(() => {
        if (active) setBacklinks([]);
      });
    return () => {
      active = false;
    };
  }, [focusedNote?.path, workspace?.root, index?.revision]);
  return { activeTab, currentTaskReminder, reminderSummary };
}
export type NotificationsModel = ReturnType<typeof useNotifications>;
