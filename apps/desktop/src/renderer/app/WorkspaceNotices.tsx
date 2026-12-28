import { platform as hostPlatform } from '../../platform/index.ts';
import { Bell, X } from 'lucide-react';
import type { DraftStateModel } from '../features/editor/useDraftState.ts';
import type { LibraryUiModel } from '../features/workspace/useLibraryUi.ts';
import type { GitStateModel } from '../features/sync/useGitState.ts';
import type { DraftRecoveryModel } from '../features/recovery/useDraftRecovery.ts';
import type { NotificationsModel } from '../features/workspace/useNotifications.ts';
import type { TaskNavigationModel } from '../features/tasks/useTaskNavigation.ts';
import type { DocumentSaveModel } from '../features/editor/useDocumentSave.ts';
import type { WorkspaceStateModel } from '../features/workspace/useWorkspaceState.ts';
import type { TaskStateModel } from '../features/tasks/useTaskState.ts';
import type { InboxActionsModel } from '../features/tasks/useInboxActions.ts';

type Props = {
  session: {
    draftStatePort: DraftStateModel;
    libraryUiPort: LibraryUiModel;
    gitStatePort: GitStateModel;
    workspaceStatePort: WorkspaceStateModel;
    taskStatePort: TaskStateModel;
  };
  actions: {
    draftRecoveryPort: DraftRecoveryModel;
    notificationsPort: NotificationsModel;
    inboxActionsPort: InboxActionsModel;
  };
  routes: { taskNavigationPort: TaskNavigationModel };
  documents: { documentSavePort: DocumentSaveModel };
};
export function WorkspaceNotices({ session, actions, routes, documents }: Props) {
  const { draftStatePort, libraryUiPort, gitStatePort, workspaceStatePort, taskStatePort } = session;
  const { draftRecoveryPort, notificationsPort, inboxActionsPort } = actions;
  const { taskNavigationPort } = routes;
  const { documentSavePort } = documents;
  const { message, closePrompt, setMessage, later, saveOptions, recovery, busy, deferRecovery } = draftStatePort;
  const { createAs, fileAction } = libraryUiPort;
  const { gitHistory, gitConflict } = gitStatePort;
  const { manageDrafts } = draftRecoveryPort;
  const { reminderSummary } = notificationsPort;
  const { openTasks } = taskNavigationPort;
  const { run } = documentSavePort;
  const { workspace } = workspaceStatePort;
  const { setTaskReminder } = taskStatePort;
  const { dismissTaskReminder } = inboxActionsPort;
  return (
    <>
      {message && !createAs && !fileAction && !gitHistory && !gitConflict && !closePrompt && (
        <div className="banner error" role="alert">
          <span>{message}</span>
          <button className="icon-button" aria-label="关闭提示" onClick={() => setMessage('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {!later && saveOptions.prompt && (recovery.items.length > 0 || recovery.damaged > 0 || recovery.notice) && (
        <aside className="draft-banner" aria-label="草稿恢复提示">
          <span>
            {recovery.items.length
              ? '发现 ' + recovery.items.length + ' 条未处理草稿'
              : recovery.notice || '部分草稿无法读取'}
          </span>
          <button className="button" disabled={busy} onClick={manageDrafts}>
            查看草稿
          </button>
          <button className="button" onClick={() => deferRecovery(true)}>
            稍后处理
          </button>
        </aside>
      )}
      {reminderSummary && (
        <aside className="task-reminder-banner" aria-label="到期任务提醒">
          <span className="task-reminder-title">
            <Bell size={16} aria-hidden="true" />
            <span role="status">任务到期提醒</span>
          </span>
          {reminderSummary.dueToday > 0 && (
            <button type="button" className="button" disabled={busy} onClick={() => openTasks('今天到期')}>
              今天到期（{reminderSummary.dueToday}）
            </button>
          )}
          {reminderSummary.overdue > 0 && (
            <button type="button" className="button" disabled={busy} onClick={() => openTasks('已逾期')}>
              已逾期（{reminderSummary.overdue}）
            </button>
          )}
          <button
            className="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (workspace)
                  setTaskReminder(await hostPlatform.reminders.snooze(workspace.root, reminderSummary.date));
              })
            }
          >
            延后 15 分钟
          </button>
          <button
            type="button"
            className="icon-button task-reminder-dismiss"
            aria-label="关闭到期提醒"
            disabled={busy}
            onClick={dismissTaskReminder}
          >
            <X size={16} />
          </button>
        </aside>
      )}
    </>
  );
}
