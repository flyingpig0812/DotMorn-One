import { type TaskItem, type TaskPriority } from './contracts.ts';
import { searchText } from './knowledge.ts';

// 逻辑筛选与文件名解耦，避免把同名普通笔记误归为收件箱。
export const inboxSource = 'inbox';

// Keep the user's preferred day across short months, e.g. Jan 31 → Feb 28 → Mar 31.
export function calendarDate(month: string, offset: number, preferredDay: number) {
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number + offset, 0));
  last.setUTCDate(Math.min(last.getUTCDate(), Math.max(1, preferredDay)));
  return last.toISOString().slice(0, 10);
}

export const taskFilters = ['未完成', '今天到期', '已逾期', '已完成', '全部'] as const;
export type TaskView = {
  filter: typeof taskFilters[number];
  // 空字符串代表所有来源，notes 代表所有普通笔记，具体来源使用库内 Markdown 路径。
  source: string;
  project: string;
  priority: TaskPriority | 'unset' | '';
  query: string;
};

export function taskView(options: Partial<TaskView> = {}): TaskView {
  return { filter: '全部', source: '', project: '', priority: '', query: '', ...options };
}

export function inboxView() {
  return taskView({ source: inboxSource });
}

export function taskSection(view: TaskView) {
  if (view.source === inboxSource) return '收件箱';
  if (view.source) return '笔记待办';
  if (view.filter !== '全部' && view.filter !== '未完成') return view.filter;
  return view.project ? '项目' : '全部任务';
}

export function matchStatus(task: TaskItem, filter: TaskView['filter'], today: string) {
  switch (filter) {
    case '全部': return true;
    case '未完成': return !task.completed;
    case '已完成': return task.completed;
    case '今天到期': return !task.completed && task.dueDate === today;
    case '已逾期': return !task.completed && !!task.dueDate && task.dueDate < today;
  }
}

function matchSource(task: TaskItem, source: string) {
  if (source === inboxSource) return task.inbox;
  if (source === 'notes') return !task.inbox;
  return source === '' || task.path === source;
}

export function filterTasks(records: TaskItem[], view: TaskView, today: string) {
  const keyword = searchText(view.query.trim());
  return records.filter((task) => {
    return matchSource(task, view.source) && matchStatus(task, view.filter, today) &&
      (!view.project || task.project === view.project) &&
      (!view.priority || (task.priority ?? 'unset') === view.priority) &&
      (!keyword || searchText(task.text).includes(keyword) || searchText(task.path).includes(keyword));
  });
}

export function canOrderInbox(view: TaskView) {
  return view.source === inboxSource && view.filter === '全部' && !view.query.trim() && !view.project && !view.priority;
}
