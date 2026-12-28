import { Download } from 'lucide-react';
import { type TaskCenterProps } from './taskModel.ts';
import type { TaskRemindersModel } from './useTaskReminders.ts';
import type { TaskTransferModel } from './useTaskTransfer.ts';
import type { TaskFiltersModel } from './useTaskFilters.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';
import type { TaskFormModel } from './useTaskForm.ts';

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
          aria-label="全局快录快捷键"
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
            {quickAddState?.backend === 'wayland' ? '向系统申请全局快速录入快捷键' : '启用全局快速录入快捷键'}
          </label>
          <label className="task-reminder-field">
            快捷键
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
            保存快捷键
          </button>
          {quickAddState && (
            <p role="status">
              {quickAddState.pending
                ? '等待桌面授权，快捷键尚未启用。'
                : quickAddState.active
                  ? `已启用 · ${quickAddState.trigger || quickAddState.settings.accelerator}`
                  : '全局快捷键未启用。'}
            </p>
          )}
          {quickAddState?.error && <p role="alert">{quickAddState.error}</p>}
          <p>默认关闭；注册成功后，在任意窗口按快捷键可唤起 DotMorn One 并打开新建任务。</p>
        </form>
      )}

      {ioOpen && (
        <section className="task-reminder-settings" aria-label="任务导入导出">
          <div className="base-editor-row">
            <strong>导出当前筛选结果（{results.length} 条）：</strong>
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
            <span>批量导入到任务收件箱（支持 Markdown 待办、JSON 数组、CSV 或纯文本行）</span>
            <textarea
              rows={4}
              value={importText}
              placeholder={'- [ ] 核对发布清单 📅 2026-12-20 ⏫ #项目/DotMorn-One'}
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
              预览导入
            </button>
            {report && (
              <div role="status" className="task-inspect">
                <b>
                  共 {report.count} 条 · {report.errors.length} 个问题 · 重复候选 {report.duplicates.length} 条
                </b>
                {!!report.duplicates.length && (
                  <p>可能重复的行（确认后仍将导入） · {report.duplicates.join('、')}</p>
                )}
                {report.errors.map((err, i) => (
                  <div key={i}>{err}</div>
                ))}
                {!report.errors.length &&
                  report.entries.map((t, i) => (
                    <div key={i}>
                      {i + 1}. {t.text}　{t.dueDate} {t.project}
                    </div>
                  ))}
                {saving && <progress aria-label="正在校验并写入任务" />}
              </div>
            )}
            {importPreview && (
              <button
                type="button"
                className="button primary"
                disabled={!importPreview.length || saving}
                onClick={() => void confirmImport()}
              >
                确认导入 {importPreview.length} 条
              </button>
            )}
          </div>
        </section>
      )}

      {reminderDraft && (
        <form
          id="task-reminder-settings"
          className="task-reminder-settings"
          aria-label="到期提醒设置"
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
            启用到期提醒
          </label>
          <label className="task-reminder-field">
            每日提醒时间
            <input
              type="time"
              required
              value={reminderDraft.time}
              disabled={busy}
              onChange={(event) => setReminderDraft({ ...reminderDraft, time: event.target.value })}
            />
          </label>
          <button className="button" type="submit" disabled={busy || notificationBusy}>
            保存提醒设置
          </button>
          <p>按本机时间，在 DotMorn One 中显示当前笔记库的到期和逾期任务。</p>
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
            同时发送 Windows 通知
          </label>
          {notificationStatus && notificationStatus !== 'unsupported' && (
            <button
              className="button"
              type="button"
              disabled={busy || notificationBusy}
              onClick={() => void windowsNotificationAction('configure')}
            >
              创建或更新通知快捷方式
            </button>
          )}
          {notificationStatus === 'ready' && (
            <button
              className="button"
              type="button"
              disabled={busy || notificationBusy}
              onClick={() => void windowsNotificationAction('test')}
            >
              发送测试通知
            </button>
          )}
          {notificationStatus === 'needsShortcut' && <p>请先配置当前便携版的开始菜单快捷方式。</p>}
          {notificationStatus === 'unsupported' && <p>请在支持系统通知的 Windows 便携版中使用。</p>}
          {notificationMessage && <p role="status">{notificationMessage}</p>}
        </form>
      )}
    </>
  );
}
