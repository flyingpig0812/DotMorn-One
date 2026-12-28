import { Search } from 'lucide-react';
import { inboxSource } from '../../../shared/task-view.ts';
import { taskFilters, type TaskView } from '../../../shared/task-view.ts';
import { priorityLabels, type TaskCenterProps } from './taskModel.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';
import type { TaskFiltersModel } from './useTaskFilters.ts';
import type { TaskDragModel } from './useTaskDrag.ts';

type Props = {
  taskRecordsModel: TaskRecordsModel;
  taskFiltersModel: TaskFiltersModel;
  taskDragModel: TaskDragModel;
  props: TaskCenterProps;
};
export function TaskFilters({ taskRecordsModel, taskFiltersModel, taskDragModel, props }: Props) {
  const { onlyInbox, restrict, planned, showPlan, order, sort, saved, label, typeLabel, store } = taskRecordsModel;
  const { select, filter, query, source, sources, project, projects, priorityFilter } = taskFiltersModel;
  const { chooseView } = taskDragModel;
  const { view } = props;
  return (
    <>
      <div className="personal-tasks">
        <label>
          <input
            type="checkbox"
            role="switch"
            aria-label="仅独立任务"
            checked={onlyInbox}
            onChange={(e) => {
              restrict(e.target.checked);
              select([]);
              chooseView({ ...view, source: e.target.checked ? inboxSource : '' });
            }}
          />
          仅独立任务
        </label>
        <button
          className="button"
          aria-pressed={planned}
          onClick={() => {
            showPlan(!planned);
            if (!planned)
              chooseView({
                filter: '未完成',
                query: '',
                project: '',
                priority: '',
                source: onlyInbox ? inboxSource : '',
              });
          }}
        >
          {planned ? '退出今天计划' : '计划今天做'}
        </button>
        <select className="dt-input" aria-label="任务排序" value={order} onChange={(e) => sort(e.target.value)}>
          {['默认', '日期', '优先级'].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <details>
          <summary>个人筛选 · {saved.length}</summary>
          <div className="dt-row">
            <input
              className="dt-input"
              maxLength={30}
              placeholder="筛选名称"
              value={label}
              onChange={(e) => typeLabel(e.target.value)}
            />
            <button
              className="button"
              disabled={!label.trim() || saved.some((s) => s.name === label.trim()) || saved.length >= 24}
              onClick={() => {
                store([{ view, order, name: label.trim(), today: planned, inbox: onlyInbox }, ...saved]);
                typeLabel('');
              }}
            >
              保存筛选
            </button>
            {saved.map((t, i) => (
              <span key={i}>
                <button
                  className="button"
                  onClick={() => {
                    restrict(t.inbox);
                    showPlan(t.today);
                    sort(t.order);
                    chooseView(t.view);
                  }}
                >
                  {t.name}
                </button>
                <button
                  className="button"
                  aria-label={'移除筛选 ' + t.name}
                  onClick={() => store(saved.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </details>
      </div>
      <div className="task-controls" aria-label="任务筛选">
        <div className="task-status-filter segmented" role="group" aria-label="任务状态">
          {taskFilters.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={filter === option}
              onClick={() => chooseView({ ...view, filter: option })}
            >
              {option}
            </button>
          ))}
        </div>
        <div className="task-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="搜索任务"
            placeholder="搜索任务"
            title="按任务内容或笔记路径搜索"
            maxLength={256}
            value={query}
            onChange={(event) => chooseView({ ...view, query: event.target.value })}
          />
        </div>
        <select
          className="task-source"
          aria-label="来源笔记"
          value={source}
          onChange={(event) => chooseView({ ...view, source: event.target.value })}
        >
          <option value="">全部来源</option>
          <option value={inboxSource}>任务收件箱</option>
          {!onlyInbox && <option value="notes">笔记待办</option>}
          {source && source !== 'notes' && source !== inboxSource && !sources.includes(source) && (
            <option value={source}>{source}</option>
          )}
          {sources.map((path) => (
            <option value={path} key={path}>
              {path}
            </option>
          ))}
        </select>
        <select
          className="task-source"
          aria-label="所属项目"
          value={project}
          disabled={!projects.length && !project}
          onChange={(event) => chooseView({ ...view, project: event.target.value })}
        >
          <option value="">全部项目</option>
          {project && !projects.includes(project) && <option value={project}>{project}</option>}
          {projects.map((name) => (
            <option value={name} key={name}>
              {name}
            </option>
          ))}
        </select>
        <select
          className="task-source"
          aria-label="按优先级筛选"
          value={priorityFilter}
          onChange={(event) => chooseView({ ...view, priority: event.target.value as TaskView['priority'] })}
        >
          <option value="">全部优先级</option>
          {Object.entries(priorityLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
          <option value="unset">未设置</option>
        </select>
      </div>
    </>
  );
}
