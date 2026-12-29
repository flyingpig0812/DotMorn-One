import { tr, uiLabel } from '../../../i18n/index.ts';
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
            aria-label={tr('tasks.standaloneTasksOnly')}
            checked={onlyInbox}
            onChange={(e) => {
              restrict(e.target.checked);
              select([]);
              chooseView({ ...view, source: e.target.checked ? inboxSource : '' });
            }}
          />
          {tr('tasks.standaloneTasksOnly')}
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
          {planned ? tr('tasks.exitTodaySPlan') : tr('tasks.planForToday')}
        </button>
        <select className="dt-input" aria-label={tr('tasks.sortTasks')} value={order} onChange={(e) => sort(e.target.value)}>
          {['默认', '日期', '优先级'].map((n) => (
            <option key={n} value={n}>{uiLabel(n)}</option>
          ))}
        </select>
        <details>
          <summary>{tr('tasks.savedFilter')} {saved.length}</summary>
          <div className="dt-row">
            <input
              className="dt-input"
              maxLength={30}
              placeholder={tr('tasks.filterName')}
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
              {tr('tasks.saveFilter')}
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
                  aria-label={tr('tasks.removeFilter') + ' ' + t.name}
                  onClick={() => store(saved.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </details>
      </div>
      <div className="task-controls" aria-label={tr('tasks.taskFilters')}>
        <div className="task-status-filter segmented" role="group" aria-label={tr('tasks.status')}>
          {taskFilters.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={filter === option}
              onClick={() => chooseView({ ...view, filter: option })}
            >
              {uiLabel(option)}
            </button>
          ))}
        </div>
        <div className="task-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label={tr('tasks.searchTasks')}
            placeholder={tr('tasks.searchTasks')}
            title={tr('tasks.searchTaskContentOrNotePaths')}
            maxLength={256}
            value={query}
            onChange={(event) => chooseView({ ...view, query: event.target.value })}
          />
        </div>
        <select
          className="task-source"
          aria-label={tr('database.sourceNote')}
          value={source}
          onChange={(event) => chooseView({ ...view, source: event.target.value })}
        >
          <option value="">{tr('statistics.allSources')}</option>
          <option value={inboxSource}>{tr('tasks.taskInbox')}</option>
          {!onlyInbox && <option value="notes">{tr('tasks.noteTasks')}</option>}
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
          aria-label={tr('tasks.project2')}
          value={project}
          disabled={!projects.length && !project}
          onChange={(event) => chooseView({ ...view, project: event.target.value })}
        >
          <option value="">{tr('statistics.allProjects')}</option>
          {project && !projects.includes(project) && <option value={project}>{project}</option>}
          {projects.map((name) => (
            <option value={name} key={name}>
              {name}
            </option>
          ))}
        </select>
        <select
          className="task-source"
          aria-label={tr('tasks.filterByPriority')}
          value={priorityFilter}
          onChange={(event) => chooseView({ ...view, priority: event.target.value as TaskView['priority'] })}
        >
          <option value="">{tr('tasks.allPriorities')}</option>
          {Object.entries(priorityLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {uiLabel(label)}
            </option>
          ))}
          <option value="unset">{tr('database.unset')}</option>
        </select>
      </div>
    </>
  );
}
