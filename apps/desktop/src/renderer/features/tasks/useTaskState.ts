import { useRef, useState } from 'react';
import type { TaskDeadlineFilter, TaskReminderState } from '../../../shared/contracts.ts';
import { inboxView } from '../../../shared/task-view.ts';

export function useTaskState() {
  const [taskSidebar, setTaskSidebar] = useState(true);
  const [taskFilters, setTaskFilters] = useState(inboxView);
  const [taskToolsHost, setTaskToolsHost] = useState<HTMLDivElement | null>(null);
  const [taskSidebarHost, setTaskSidebarHost] = useState<HTMLDivElement | null>(null);
  const [taskStatsHost, setTaskStatsHost] = useState<HTMLDivElement | null>(null);
  const taskPosition = useRef({ scroll: 0, limit: 0 });
  const [taskReminder, setTaskReminder] = useState<TaskReminderState | null>(null);
  const [pendingReminder, requestReminder] = useState<{ root: string; filter: TaskDeadlineFilter | null }>();
  const [quickAddRequested, setQuickAddRequested] = useState(0);
  return {
    taskSidebar,
    taskFilters,
    taskPosition,
    setTaskFilters,
    setQuickAddRequested,
    setTaskSidebar,
    setTaskReminder,
    taskReminder,
    pendingReminder,
    requestReminder,
    setTaskToolsHost,
    taskToolsHost,
    taskSidebarHost,
    taskStatsHost,
    quickAddRequested,
    setTaskStatsHost,
    setTaskSidebarHost,
  };
}
export type TaskStateModel = ReturnType<typeof useTaskState>;
