import { type DragEvent, type RefObject } from 'react';
import type {
  IndexState,
  TaskDraft,
  TaskInboxDestination,
  TaskItem,
  TaskPriority,
  TaskReminderSettings,
  TaskRepeat,
} from '../../../shared/contracts.ts';
import { type TaskView } from '../../../shared/task-view.ts';

export type FormState = { kind: 'new'; continued?: boolean } | { kind: 'edit'; task: TaskItem };
export type DropTarget = { offset: number; direction: 'before' | 'after' };
export const pageSize = 80;
export const emptyDraft: TaskDraft = { text: '', dueDate: null, priority: null, project: null, repeat: null };
export const priorityLabels: Record<TaskPriority, string> = { high: '高', medium: '中', low: '低' };
export const repeatLabels: Record<TaskRepeat, string> = { daily: '每天', weekly: '每周', monthly: '每月' };
export const inboxDragType = 'application/x-mynode-inbox-task';
export function dropDirection(event: DragEvent<HTMLLIElement>) {
  const { top, height } = event.currentTarget.getBoundingClientRect();
  return event.clientY < top + height / 2 ? 'before' : 'after';
}

export function todayKeys(tasks: TaskItem[]) {
  const map = new Map<TaskItem, string>(),
    counts = new Map<string, number>();
  for (const task of tasks) {
    const key = JSON.stringify([task.path, task.text, task.project]);
    const ordinal = counts.get(key) ?? 0;
    counts.set(key, ordinal + 1);
    map.set(task, key + ':' + ordinal);
  }
  return map;
}
export type UserFilter = { view: TaskView; order: string; name: string; today: boolean; inbox: boolean };
export type TaskCenterProps = {
  root: string;
  index: IndexState | null;
  busy: boolean;
  open: (task: TaskItem) => void;
  change: (task: TaskItem, completed: boolean) => Promise<boolean>;
  create: (draft: TaskDraft) => Promise<boolean>;
  edit: (task: TaskItem, draft: TaskDraft) => Promise<boolean>;
  remove: (task: TaskItem) => Promise<boolean>;
  move: (task: TaskItem, destination: TaskInboxDestination) => Promise<boolean>;
  clearCompleted: (revision: string, file: string) => Promise<{ ok: boolean; removed: number }>;
  reminderSettings: TaskReminderSettings | null;
  saveReminderSettings: (settings: TaskReminderSettings) => Promise<boolean>;
  view: TaskView;
  changeView: (next: TaskView) => void;
  position: RefObject<{ scroll: number; limit: number }>;
  sidebarHost: HTMLDivElement | null;
  toolsHost: HTMLDivElement | null;
  statsHost: HTMLDivElement | null;
  initialTask?: string;
  quickAddRequested?: number;
  onQuickAddHandled?: () => void;
  onImported?: () => Promise<void>;
};
