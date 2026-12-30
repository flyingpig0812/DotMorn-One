import { tr } from '../../../i18n/index.ts';
import { errorMessage } from '../../../shared/errors.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useState } from 'react';
import type {
  TaskQuickAddSettings,
  TaskQuickAddState,
  TaskReminderSettings,
  WindowsTaskNotificationStatus,
} from '../../../shared/contracts.ts';
import { type TaskCenterProps } from './taskModel.ts';
import type { TaskFormModel } from './useTaskForm.ts';

export function useTaskReminders(props: TaskCenterProps, taskFormModel: TaskFormModel) {
  const { root, busy, saveReminderSettings } = props;
  const { setNotice } = taskFormModel;
  const [reminderDraft, setReminderDraft] = useState<TaskReminderSettings | null>(null);
  const [notificationStatus, setNotificationStatus] = useState<WindowsTaskNotificationStatus | null>(null);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  const [quickAddState, setQuickAddState] = useState<TaskQuickAddState | null>(null);
  const [quickAddDraft, setQuickAddDraft] = useState<TaskQuickAddSettings | null>(null);
  const [savingShortcut, setSavingShortcut] = useState(false);
  const watchingPortal = !!quickAddDraft && quickAddState?.backend === 'wayland' && !savingShortcut;
  useEffect(() => {
    if (!watchingPortal) return;
    // Desktop settings can change or revoke the binding while this form is
    // open. Refresh only the observed system status and keep the user's draft.
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const state = await hostPlatform.reminders.getTaskQuickAdd();
        if (!stopped) setQuickAddState(state);
      } catch {
        if (!stopped)
          setQuickAddState((s) => s && { ...s, active: false, pending: false, error: '无法确认系统快捷键状态。' });
      }
      if (!stopped) timer = setTimeout(refresh, 1000);
    };
    timer = setTimeout(refresh, 350);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [watchingPortal]);
  const reminderSettingsOpen = reminderDraft !== null;

  useEffect(() => {
    if (!reminderSettingsOpen) return;
    let current = true;
    setNotificationStatus(null);
    setNotificationMessage('');
    hostPlatform.reminders
      .getWindowsTaskNotificationStatus(root)
      .then((status) => {
        if (current) setNotificationStatus(status);
      })
      .catch(() => {
        if (current) setNotificationMessage('无法读取 Windows 通知状态。');
      });
    return () => {
      current = false;
    };
  }, [root, reminderSettingsOpen]);

  async function saveReminder() {
    if (reminderDraft && !busy && !notificationBusy && (await saveReminderSettings(reminderDraft)))
      setReminderDraft(null);
  }

  async function toggleQuickAddPanel() {
    if (quickAddDraft) {
      setQuickAddDraft(null);
      return;
    }
    try {
      const state = await hostPlatform.reminders.getTaskQuickAdd();
      setQuickAddState(state);
      setQuickAddDraft(state.settings);
    } catch {
      setNotice('无法读取全局快录快捷键配置。');
    }
  }

  async function saveQuickAdd() {
    if (!quickAddDraft || busy || savingShortcut) return;
    setSavingShortcut(true);
    try {
      const state = await hostPlatform.reminders.setTaskQuickAdd(quickAddDraft);
      setQuickAddState(state);
      setQuickAddDraft(state.settings);
      setNotice(
        state.backend === 'wayland'
          ? ''
          : (state.error ??
              (state.active
                ? tr('tasks.quickEntryShortcutEnabled', { shortcut: state.settings.accelerator })
                : tr('tasks.quickEntryDisabled'))),
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '无法保存全局快捷键。');
    } finally {
      setSavingShortcut(false);
    }
  }

  async function windowsNotificationAction(action: 'configure' | 'test') {
    setNotificationBusy(true);
    setNotificationMessage('');
    try {
      if (action === 'configure') {
        const status = await hostPlatform.reminders.configureWindowsTaskNotification(root);
        setNotificationStatus(status);
        setNotificationMessage(status === 'ready' ? '开始菜单快捷方式已就绪。' : 'Windows 通知快捷方式尚未就绪。');
      } else {
        await hostPlatform.reminders.testWindowsTaskNotification(root);
        setNotificationMessage('测试通知已交给 Windows，请查看通知横幅或通知中心。');
      }
    } catch (error) {
      setNotificationMessage(errorMessage(error, '无法发送或配置 Windows 通知。'));
    } finally {
      setNotificationBusy(false);
    }
  }
  return {
    notificationBusy,
    reminderDraft,
    setQuickAddDraft,
    setReminderDraft,
    quickAddDraft,
    toggleQuickAddPanel,
    saveQuickAdd,
    savingShortcut,
    quickAddState,
    saveReminder,
    notificationStatus,
    windowsNotificationAction,
    notificationMessage,
  };
}
export type TaskRemindersModel = ReturnType<typeof useTaskReminders>;
