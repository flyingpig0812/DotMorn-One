import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { TaskInboxDestination, TaskItem } from '../../../shared/contracts.ts';
import { type TaskView } from '../../../shared/task-view.ts';
import { DropTarget, inboxDragType, dropDirection, type TaskCenterProps } from './taskModel.ts';
import type { TaskFormModel } from './useTaskForm.ts';
import type { TaskFiltersModel } from './useTaskFilters.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';

export function useTaskDrag(
  taskFormModel: TaskFormModel,
  props: TaskCenterProps,
  taskFiltersModel: TaskFiltersModel,
  taskRecordsModel: TaskRecordsModel,
) {
  const { setNotice, saving } = taskFormModel;
  const { changeView, move, busy } = props;
  const { inboxRevision, canReorder } = taskFiltersModel;
  const { reloadRecords } = taskRecordsModel;
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const draggedTask = useRef<TaskItem | null>(null);

  function chooseView(next: TaskView) {
    resetDrag();
    setNotice('');
    changeView(next);
  }
  useEffect(() => {
    if (draggedTask.current && draggedTask.current.revision !== inboxRevision) {
      draggedTask.current = null;
      setDropTarget(null);
      setNotice('收件箱已变化，任务列表已刷新，请重新拖动。');
    }
  }, [inboxRevision]);

  async function moveTask(task: TaskItem, destination: TaskInboxDestination) {
    setNotice('');
    const ok = await move(task, destination);
    if (!ok) setNotice('收件箱已变化，请刷新任务列表后重试。');
    await reloadRecords();
  }

  function resetDrag() {
    draggedTask.current = null;
    setDropTarget(null);
  }

  function startDrag(event: DragEvent, task: TaskItem) {
    if (!canReorder || busy || saving) {
      event.preventDefault();
      return;
    }
    setNotice('');
    draggedTask.current = task;
    event.dataTransfer.setData(inboxDragType, 'move');
    event.dataTransfer.effectAllowed = 'move';
  }

  function dragSource(event: DragEvent<HTMLLIElement>, target: TaskItem) {
    if (!canReorder || busy || saving || !target.inbox || !event.dataTransfer.types.includes(inboxDragType))
      return null;
    const source = draggedTask.current;
    if (source?.offset === target.offset && source.revision === target.revision) return null;
    return source;
  }

  function hoverTask(event: DragEvent<HTMLLIElement>, task: TaskItem) {
    if (!dragSource(event, task)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const direction = dropDirection(event);
    setDropTarget((current) =>
      current?.offset === task.offset && current.direction === direction
        ? current
        : { offset: task.offset, direction },
    );
  }

  function leaveTask(event: DragEvent<HTMLLIElement>, task: TaskItem) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    setDropTarget((current) => (current?.offset === task.offset ? null : current));
  }

  function dropTask(event: DragEvent<HTMLLIElement>, target: TaskItem) {
    const source = dragSource(event, target);
    if (!source) return;
    event.preventDefault();
    resetDrag();
    if (source.revision !== target.revision) {
      setNotice('收件箱已变化，请刷新任务列表后重试。');
      void reloadRecords();
      return;
    }
    void moveTask(source, { direction: dropDirection(event), targetOffset: target.offset });
  }
  return { chooseView, dropTarget, hoverTask, leaveTask, dropTask, startDrag, resetDrag, moveTask };
}
export type TaskDragModel = ReturnType<typeof useTaskDrag>;
