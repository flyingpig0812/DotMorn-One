import { platform as hostPlatform } from '../../../platform/index.ts';
import type {
  TaskDraft,
  TaskInboxDestination,
  TaskItem,
  TaskReminderSettings,
} from '../../../shared/contracts.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { TabHistoryModel } from '../tabs/useTabHistory.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { TaskStateModel } from './useTaskState.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { IndexRefreshModel } from '../background/useIndexRefresh.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';

export function useInboxActions(
  {
    tabStatePort,
    workspaceStatePort,
    taskStatePort,
    draftStatePort,
  }: {
    tabStatePort: TabStateModel;
    workspaceStatePort: WorkspaceStateModel;
    taskStatePort: TaskStateModel;
    draftStatePort: DraftStateModel;
  },
  { tabHistoryPort }: { tabHistoryPort: TabHistoryModel },
  {
    documentSavePort,
    indexRefreshPort,
    documentTabsPort,
  }: {
    documentSavePort: DocumentSaveModel;
    indexRefreshPort: IndexRefreshModel;
    documentTabsPort: DocumentTabsModel;
  },
) {
  const { tabsRef } = tabStatePort;
  const { closeTab } = tabHistoryPort;
  const { run } = documentSavePort;
  const { workspaceRef } = workspaceStatePort;
  const { setTaskReminder, taskReminder } = taskStatePort;
  const { setMessage } = draftStatePort;
  const { refreshIndex } = indexRefreshPort;
  const { updateEntries } = documentTabsPort;
  function returnToNotes() {
    const taskTab = tabsRef.current.tabs.find((tab) => tab.kind === 'tasks');
    if (taskTab) closeTab(taskTab);
  }

  async function saveTaskReminder(settings: TaskReminderSettings) {
    let saved = false;
    await run(async () => {
      const root = workspaceRef.current?.root;
      if (!root) return;
      const state = await hostPlatform.reminders.setTaskReminder(root, settings);
      if (workspaceRef.current?.root !== root) return;
      setTaskReminder(state);
      saved = true;
    });
    return saved;
  }

  function dismissTaskReminder() {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || taskReminder?.root !== root || !taskReminder.summary) return;
      const state = await hostPlatform.reminders.dismissTaskReminder(root, taskReminder.summary.date);
      if (workspaceRef.current?.root === root) setTaskReminder(state);
    });
  }

  async function updateTask(task: TaskItem, completed: boolean) {
    let saved = false;
    await run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || tabsRef.current.active !== 'tasks') return;
      const { path, revision, offset } = task;
      const applied = await hostPlatform.tasks.setTask({ root, path, revision, offset, completed });
      saved = applied;
      if (!applied) setMessage('来源笔记已变化，任务列表已刷新，请重新确认。');
      await refreshIndex(root);
    });
    return saved;
  }

  async function taskMutation(action: (root: string) => Promise<boolean>) {
    let applied = false;
    await run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || tabsRef.current.active !== 'tasks') return;
      applied = await action(root);
      if (!applied) setMessage('任务或收件箱已发生变化，请刷新列表后重试。');
      await refreshIndex(root);
    });
    return applied;
  }

  function createInboxTask(task: TaskDraft) {
    return taskMutation((root) => hostPlatform.tasks.createInboxTask(root, task));
  }

  function editInboxTask(task: TaskItem, draft: TaskDraft) {
    return taskMutation((root) =>
      hostPlatform.tasks.editTask({
        root,
        path: task.path,
        revision: task.revision,
        offset: task.offset,
        ...draft,
      }),
    );
  }

  function deleteInboxTask(task: TaskItem) {
    return taskMutation((root) =>
      hostPlatform.tasks.deleteInboxTask({ root, path: task.path, revision: task.revision, offset: task.offset }),
    );
  }

  function moveInboxTask(task: TaskItem, destination: TaskInboxDestination) {
    return taskMutation((root) =>
      hostPlatform.tasks.moveInboxTask({
        root,
        path: task.path,
        revision: task.revision,
        offset: task.offset,
        ...destination,
      }),
    );
  }

  async function clearInboxCompleted(revision: string, file: string) {
    let result = { ok: false, removed: 0 };
    await run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || tabsRef.current.active !== 'tasks') return;
      result = await hostPlatform.tasks.clearInboxCompleted(root, revision, file);
      if (!result.ok) setMessage('任务收件箱已发生变化，请刷新列表后重试。');
      updateEntries(await hostPlatform.vault.list());
      await refreshIndex(root);
    });
    return result;
  }
  return {
    returnToNotes,
    updateTask,
    createInboxTask,
    editInboxTask,
    deleteInboxTask,
    moveInboxTask,
    clearInboxCompleted,
    saveTaskReminder,
    dismissTaskReminder,
  };
}
export type InboxActionsModel = ReturnType<typeof useInboxActions>;
