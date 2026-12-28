import type { TaskItem } from '../../../shared/contracts.ts';
import { type TaskCenterProps } from './taskModel.ts';
import type { TaskFormModel } from './useTaskForm.ts';
import type { TaskFiltersModel } from './useTaskFilters.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';

export function useTaskActions(
  taskFormModel: TaskFormModel,
  taskFiltersModel: TaskFiltersModel,
  taskRecordsModel: TaskRecordsModel,
  props: TaskCenterProps,
) {
  const { setNotice, saving } = taskFormModel;
  const { select, multi, childrenOf, multipleInboxes, inboxRevision, inboxCompleted, inboxTasks } =
    taskFiltersModel;
  const { reloadRecords, predict, setRecords, all } = taskRecordsModel;
  const { onImported, busy, change: commitCompletion, remove, clearCompleted } = props;
  async function finish(message: string) {
    setNotice(message);
    select([]);
    multi(false);
    await reloadRecords();
    await onImported?.();
  }
  async function change(task: TaskItem, completed: boolean) {
    if (busy || saving) return;
    predict(task, { completed });
    try {
      if (!(await commitCompletion(task, completed))) {
        setRecords(all);
        setNotice('本次状态未保存，正在核对来源文件。');
      }
    } finally {
      await reloadRecords();
    }
  }

  async function deleteTask(task: TaskItem) {
    const count = childrenOf(task).length;
    if (
      !window.confirm('删除收件箱任务“' + task.text + '”' + (count ? '及全部 ' + count + ' 项子任务' : '') + '？')
    )
      return;
    predict(task, null);
    const ok = await remove(task);
    if (!ok) setRecords(all);
    if (!ok) setNotice('任务或收件箱已变化，请刷新后重试。');
    await reloadRecords();
  }

  async function clearDone() {
    if (multipleInboxes || !inboxRevision || !inboxCompleted.length) return;
    if (!window.confirm(`将从任务收件箱移除 ${inboxCompleted.length} 项已完成任务。继续吗？`)) return;
    const result = await clearCompleted(inboxRevision, inboxTasks[0].path);
    if (!result.ok) setNotice('收件箱已变化，请刷新任务列表后重试。');
    else setNotice(`已清理 ${result.removed} 项已完成任务。`);
    await reloadRecords();
  }
  return { clearDone, finish, change, deleteTask };
}
export type TaskActionsModel = ReturnType<typeof useTaskActions>;
