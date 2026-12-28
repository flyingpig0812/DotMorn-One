import { useMemo } from 'react';
import {
  ChartNoAxesCombined,
  CalendarDays,
  CircleAlert,
  CircleCheck,
  FileCheck2,
  Hash,
  Inbox,
  ListChecks,
  type LucideIcon,
} from 'lucide-react';
import type { TaskItem } from '../../../shared/contracts.ts';
import { inboxView, matchStatus, taskSection, taskView, type TaskView } from '../../../shared/task-view.ts';

export function TaskSidebar({
  records,
  today,
  view,
  choose,
  onlyInbox,
  registered = [],
  stats,
  statistics,
}: {
  stats?: boolean;
  statistics?: () => void;
  registered?: string[];
  onlyInbox?: boolean;
  records: TaskItem[] | null;
  today: string;
  view: TaskView;
  choose: (next: TaskView) => void;
}) {
  const counts = useMemo(() => {
    const projects = new Map<string, number>(registered.map((name) => [name, 0]));
    let inbox = 0,
      due = 0,
      overdue = 0,
      completed = 0;
    for (const task of records ?? []) {
      if (task.inbox) inbox++;
      if (matchStatus(task, '今天到期', today)) due++;
      if (matchStatus(task, '已逾期', today)) overdue++;
      if (task.completed) completed++;
      if (task.project) projects.set(task.project, (projects.get(task.project) ?? 0) + 1);
    }
    return {
      inbox,
      due,
      overdue,
      completed,
      projects: [...projects].sort(([a], [b]) => a.localeCompare(b, 'zh-CN')),
    };
  }, [records, today, registered]);
  const current = taskSection(view);
  function item(Icon: LucideIcon, name: string, count: number, next: TaskView, project = false) {
    const selected = project ? current === '项目' && view.project === name : current === name;
    const label = project ? '项目 ' + name : name;
    return (
      <button
        key={label}
        type="button"
        className="task-category"
        title={label}
        aria-label={label}
        aria-current={!stats && selected ? 'page' : undefined}
        onClick={() => choose(next)}
      >
        <Icon size={16} aria-hidden="true" />
        <span>{name}</span>
        <small>{records ? count : '…'}</small>
      </button>
    );
  }
  const total = records?.length ?? 0;
  return (
    <>
      <section aria-label="任务视图">
        <h2>任务视图</h2>
        {item(Inbox, '收件箱', counts.inbox, inboxView())}
        {item(CalendarDays, '今天到期', counts.due, taskView({ filter: '今天到期' }))}
        {item(CircleAlert, '已逾期', counts.overdue, taskView({ filter: '已逾期' }))}
        {item(CircleCheck, '已完成', counts.completed, taskView({ filter: '已完成' }))}
        {item(ListChecks, '全部任务', total, taskView())}
        <button
          type="button"
          className="task-category"
          aria-current={stats ? 'page' : undefined}
          title="统计"
          onClick={statistics}
        >
          <ChartNoAxesCombined size={16} />
          <span>统计</span>
        </button>
      </section>
      {!onlyInbox && (
        <section aria-label="笔记关联">
          <h2>笔记关联</h2>
          {item(FileCheck2, '笔记待办', total - counts.inbox, taskView({ source: 'notes' }))}
        </section>
      )}
      {!!counts.projects.length && (
        <section aria-label="项目">
          <h2>项目</h2>
          {counts.projects.map(([project, count]) => item(Hash, project, count, taskView({ project }), true))}
        </section>
      )}
    </>
  );
}
