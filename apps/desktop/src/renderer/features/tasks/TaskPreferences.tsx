import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { Download } from 'lucide-react';
import { priorityLabels, type TaskCenterProps } from './taskModel.ts';
import type { TaskRemindersModel } from './useTaskReminders.ts';
import type { TaskTransferModel } from './useTaskTransfer.ts';
import type { TaskFiltersModel } from './useTaskFilters.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';
import type { TaskFormModel } from './useTaskForm.ts';

function importError(error: string) {
  const match = /^第 (\d+) 行 · (?:第 (\d+) 列 · )?(.+)$/u.exec(error);
  if (!match) return uiMessage(error);
  const [, line, column, message] = match;
  const issue = uiLabel(message);
  return tr('tasks.importLine', { line, issue: column ? tr('tasks.importColumn', { column, issue }) : issue });
}

type Props = {
  taskRemindersModel: TaskRemindersModel;
  props: TaskCenterProps;
  taskTransferModel: TaskTransferModel;
  taskFiltersModel: TaskFiltersModel;
  taskRecordsModel: TaskRecordsModel;
  taskFormModel: TaskFormModel;
};
export function TaskPreferences({
  taskRemindersModel,
  props,
  taskTransferModel,
  taskFiltersModel,
  taskRecordsModel,
  taskFormModel,
}: Props) {
  const {
    quickAddDraft,
    saveQuickAdd,
    savingShortcut,
    setQuickAddDraft,
    quickAddState,
    reminderDraft,
    saveReminder,
    setReminderDraft,
    notificationBusy,
    notificationStatus,
    windowsNotificationAction,
    notificationMessage,
  } = taskRemindersModel;
  const { busy } = props;
  const {
    ioOpen,
    exportTasks,
    importText,
    setImportText,
    setImportPreview,
    previewImport,
    importPreview,
    confirmImport,
  } = taskTransferModel;
  const { results } = taskFiltersModel;
  const { review, report } = taskRecordsModel;
  const { saving } = taskFormModel;
  return (
    <>
      {quickAddDraft && (
        <form
          className="task-reminder-settings"
          aria-label={tr('tasks.globalQuickEntryShortcut')}
          onSubmit={(event) => {
            event.preventDefault();
            void saveQuickAdd();
          }}
        >
          <label className="task-reminder-field">
            <input
              type="checkbox"
              checked={quickAddDraft.enabled}
              disabled={busy || savingShortcut}
              onChange={(event) => setQuickAddDraft({ ...quickAddDraft, enabled: event.target.checked })}
            />
            {quickAddState?.backend === 'wayland' ? tr('tasks.requestASystemWideQuickEntryShortcut') : tr('tasks.enableGlobalShortcut')}
          </label>
          <label className="task-reminder-field">
            {tr('settings.keyboardShortcuts')}
            <input
              type="text"
              disabled={busy || savingShortcut}
              value={quickAddDraft.accelerator}
              maxLength={64}
              placeholder="CommandOrControl+Alt+Shift+T"
              onChange={(event) => setQuickAddDraft({ ...quickAddDraft, accelerator: event.target.value })}
            />
          </label>
          <button className="button" type="submit" disabled={busy || savingShortcut}>
            {tr('tasks.saveShortcut')}
          </button>
          {quickAddState && (
            <p role="status">
              {quickAddState.pending
                ? tr('tasks.waitingForDesktopPermissionShortcutInactive')
                : quickAddState.active
                  ? tr('interfaceText.enabledShortcut', { trigger: quickAddState.trigger || quickAddState.settings.accelerator || '—' })
                  : tr('tasks.globalShortcutDisabled')}
            </p>
          )}
          {quickAddState?.error && <p role="alert">{uiMessage(quickAddState.error)}</p>}
          <p>{tr('tasks.offByDefaultAfterRegistrationUseThis')}</p>
        </form>
      )}

      {ioOpen && (
        <section className="task-reminder-settings" aria-label={tr('tasks.importExportTasks')}>
          <div className="base-editor-row">
            <strong>{tr('tasks.exportFilteredResults')}{results.length} {tr('tasks.items2')}</strong>
            <button
              type="button"
              className="button"
              disabled={!results.length}
              onClick={() => exportTasks('markdown')}
            >
              <Download size={14} /> Markdown
            </button>
            <button type="button" className="button" disabled={!results.length} onClick={() => exportTasks('csv')}>
              <Download size={14} /> CSV
            </button>
            <button
              type="button"
              className="button"
              disabled={!results.length}
              onClick={() => exportTasks('json')}
            >
              <Download size={14} /> JSON
            </button>
          </div>
          <label className="task-form-field">
            <span>{tr('tasks.importIntoInboxMarkdownTasksJsonArrays')}</span>
            <textarea
              rows={4}
              value={importText}
              placeholder={tr('tasks.reviewReleaseChecklist20261220')}
              onChange={(event) => {
                setImportText(event.target.value);
                setImportPreview(null);
                review(undefined);
              }}
            />
          </label>
          <div className="base-editor-row">
            <button
              type="button"
              className="button"
              disabled={!importText.trim() || saving}
              onClick={previewImport}
            >
              {tr('tasks.previewImport')}
            </button>
            {report && (
              <div role="status" className="task-inspect">
                <b>
                  {tr('database.total2')} {report.count} {tr('tasks.entries')} {report.errors.length} {tr('tasks.issuesPossibleDuplicates')} {report.duplicates.length} {tr('database.rows')}
                </b>
                {!!report.duplicates.length && (
                  <p>{tr('tasks.potentialDuplicatesIncludedIfConfirmed')} {report.duplicates.join(tr('common.listSeparator'))}</p>
                )}
                {report.errors.map((err, i) => (
                  <div key={i}>{importError(err)}</div>
                ))}
                {!report.errors.length &&
                  report.entries.map((t, i) => (
                    <div key={i}>
                      {i + 1}. {[t.text, t.dueDate, t.priority && uiLabel(priorityLabels[t.priority]), t.project,
                        t.completed ? tr('background.completed') : tr('tasks.incomplete'), t.completedDate]
                        .filter(Boolean).join(' · ')}
                    </div>
                  ))}
                {saving && <progress aria-label={tr('tasks.validatingAndSavingTasks')} />}
              </div>
            )}
            {importPreview && (
              <button
                type="button"
                className="button primary"
                disabled={!importPreview.length || saving}
                onClick={() => void confirmImport()}
              >
                {tr('tasks.confirmImport')} {importPreview.length} {tr('database.rows')}
              </button>
            )}
          </div>
        </section>
      )}

      {reminderDraft && (
        <form
          id="task-reminder-settings"
          className="task-reminder-settings"
          aria-label={tr('tasks.dueReminderSettings')}
          onSubmit={(event) => {
            event.preventDefault();
            void saveReminder();
          }}
        >
          <label className="task-reminder-field">
            <input
              type="checkbox"
              checked={reminderDraft.enabled}
              disabled={busy}
              onChange={(event) => setReminderDraft({ ...reminderDraft, enabled: event.target.checked })}
            />
            {tr('tasks.enableDueReminders')}
          </label>
          <label className="task-reminder-field">
            {tr('tasks.dailyReminderTime')}
            <input
              type="time"
              required
              value={reminderDraft.time}
              disabled={busy}
              onChange={(event) => setReminderDraft({ ...reminderDraft, time: event.target.value })}
            />
          </label>
          <button className="button" type="submit" disabled={busy || notificationBusy}>
            {tr('tasks.saveReminderSettings')}
          </button>
          <p>{tr('tasks.showDueAndOverdueTasksForThis')}</p>
          <label className="task-reminder-field">
            <input
              type="checkbox"
              checked={reminderDraft.systemNotification === true}
              disabled={
                busy || notificationBusy || (!reminderDraft.systemNotification && notificationStatus !== 'ready')
              }
              onChange={(event) =>
                setReminderDraft({ ...reminderDraft, systemNotification: event.target.checked })
              }
            />
            {tr('tasks.alsoSendWindowsNotifications')}
          </label>
          {notificationStatus && notificationStatus !== 'unsupported' && (
            <button
              className="button"
              type="button"
              disabled={busy || notificationBusy}
              onClick={() => void windowsNotificationAction('configure')}
            >
              {tr('tasks.createOrUpdateNotificationShortcut')}
            </button>
          )}
          {notificationStatus === 'ready' && (
            <button
              className="button"
              type="button"
              disabled={busy || notificationBusy}
              onClick={() => void windowsNotificationAction('test')}
            >
              {tr('tasks.sendTestNotification')}
            </button>
          )}
          {notificationStatus === 'needsShortcut' && <p>{tr('tasks.setUpTheStartMenuShortcutFor')}</p>}
          {notificationStatus === 'unsupported' && <p>{tr('tasks.useAWindowsPortableBuildWithNotification')}</p>}
          {notificationMessage && <p role="status">{uiMessage(notificationMessage)}</p>}
        </form>
      )}
    </>
  );
}
