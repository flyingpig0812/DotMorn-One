import { tr, uiLabel } from '../../../i18n/index.ts';
import { TaskPages } from './TaskPages.tsx';
import { identity } from '../../../shared/task-context.ts';
import { TaskViews } from './TaskViews.tsx';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  FileText,
  GripVertical,
  Inbox,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { pageSize, emptyDraft, priorityLabels, repeatLabels, type TaskCenterProps } from './taskModel.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';
import type { TaskFiltersModel } from './useTaskFilters.ts';
import type { TaskFormModel } from './useTaskForm.ts';
import type { TaskActionsModel } from './useTaskActions.ts';
import type { TaskDragModel } from './useTaskDrag.ts';

type Props = {
  taskRecordsModel: TaskRecordsModel;
  taskFiltersModel: TaskFiltersModel;
  props: TaskCenterProps;
  taskFormModel: TaskFormModel;
  taskActionsModel: TaskActionsModel;
  taskDragModel: TaskDragModel;
};
export function TaskList({
  taskRecordsModel,
  taskFiltersModel,
  props,
  taskFormModel,
  taskActionsModel,
  taskDragModel,
}: Props) {
  const { failed, records, setFailed, setRecords, setRetry } = taskRecordsModel;
  const {
    kind,
    context,
    today,
    results,
    projects,
    canReorder,
    inboxTasks,
    source,
    sources,
    scroll,
    limit,
    childrenOf,
    parentOf,
    siblingPositions,
    batch,
    selected,
    select,
    multipleInboxes,
    keys,
    updatePlan,
    plan,
    setLimit,
  } = taskFiltersModel;
  const { root, busy, open, position } = props;
  const { saving, startEdit, startCreate, setDraft, setMoreOptions } = taskFormModel;
  const { finish, change, deleteTask } = taskActionsModel;
  const { dropTarget, hoverTask, leaveTask, dropTask, startDrag, resetDrag, moveTask } = taskDragModel;
  return (
    <>
      {failed && !records ? (
        <div className="task-empty">
          <p role="alert">{tr('tasks.unableToLoadTasks')}</p>
          <button
            className="button"
            onClick={() => {
              setFailed(false);
              setRecords(null);
              setRetry((old) => old + 1);
            }}
          >
            {tr('background.retry')}
          </button>
        </div>
      ) : !records ? (
        <p className="task-empty">{tr('tasks.loadingTasks')}</p>
      ) : kind === '看板' || kind === '月历' ? (
        <TaskViews
          context={context}
          kind={kind}
          root={root}
          today={today}
          tasks={results}
          disabled={busy || saving}
          projects={projects}
          finish={finish}
          change={change}
          edit={startEdit}
          open={open}
          create={(day) => {
            startCreate();
            setDraft({ ...emptyDraft, dueDate: day || null });
            setMoreOptions(true);
          }}
        />
      ) : !results.length ? (
        <div className="task-empty">
          {canReorder && !inboxTasks.length ? (
            <>
              <Inbox size={30} aria-hidden="true" />
              <p>{tr('tasks.yourInboxIsEmpty')}</p>
              <button className="button" type="button" disabled={busy || saving} onClick={startCreate}>
                <Plus size={15} /> {tr('tasks.createYourFirstTask')}
              </button>
            </>
          ) : source === 'notes' && !sources.length ? (
            <>
              <FileText size={30} aria-hidden="true" />
              <p>
                {tr('tasks.inANoteEnter')} <code>{tr('tasks.taskDescription2')}</code>{tr('tasks.saveTheNoteToSeeItHere')}
              </p>
            </>
          ) : (
            <p>{tr('tasks.noTasksMatchYourFilters')}</p>
          )}
        </div>
      ) : (
        <div
          className="task-scroll"
          ref={scroll}
          onScroll={(event) => {
            position.current.scroll = event.currentTarget.scrollTop;
          }}
        >
          <TaskPages list items={results.slice(0, limit)}>
            {(task) => {
              const children = childrenOf(task);
              const parent = parentOf(task);
              const { index: inboxIndex, length: siblingCount } = siblingPositions.get(task) ?? {
                index: -1,
                length: 0,
              };
              const dropClass =
                canReorder && dropTarget?.offset === task.offset ? ' task-drop-' + dropTarget.direction : '';
              const canEditNoteTask = !task.inbox && task.editable !== false;
              const id = identity(task);
              return (
                <li
                  key={id}
                  style={{ paddingLeft: Math.min(5, task.depth ?? 0) * 24 }}
                  className={`task-row${task.completed ? ' completed' : ''}${dropClass}`}
                  onDragOver={canReorder ? (event) => hoverTask(event, task) : undefined}
                  onDragLeave={canReorder ? (event) => leaveTask(event, task) : undefined}
                  onDrop={canReorder ? (event) => dropTask(event, task) : undefined}
                >
                  {batch && (
                    <input
                      type="checkbox"
                      aria-label={tr('database.select') + ' ' + task.text}
                      checked={selected.includes(id)}
                      onChange={(e) =>
                        select(e.target.checked ? [...selected, id] : selected.filter((v) => v !== id))
                      }
                    />
                  )}
                  {canReorder && task.inbox && (
                    <span
                      className="task-drag-handle"
                      title={tr('tasks.dragToReorder')}
                      aria-hidden="true"
                      draggable={!busy && !saving}
                      onDragStart={(event) => startDrag(event, task)}
                      onDragEnd={resetDrag}
                    >
                      <GripVertical size={16} />
                    </span>
                  )}
                  <input
                    type="checkbox"
                    checked={task.completed}
                    disabled={busy || saving}
                    aria-label={
                      task.text +
                      '，' +
                      (task.inbox && !multipleInboxes ? tr('tasks.taskInbox') : task.path) +
                      tr('files.no') + ' ' +
                      task.line +
                      ' ' + tr('common.line2')
                    }
                    onChange={(event) => change(task, event.target.checked)}
                  />
                  <div className="task-detail">
                    {parent && !results.includes(parent) && <small>{tr('tasks.parent')} {parent.text}</small>}
                    <div className="task-text">{task.text}</div>
                    <div className="task-writeback">
                      <small title={task.path}>
                        {task.inbox ? tr('tasks.standaloneTask') : tr('tasks.noteTasks')} {tr('tasks.writeBackTo')} {task.path} {tr('files.no')} {task.line} {tr('common.line2')}
                      </small>
                      <button
                        className="button"
                        title={tr('tasks.storedLocallyDueDateUnchanged')}
                        onClick={() => {
                          const key = keys.get(task)!;
                          updatePlan(plan.includes(key) ? plan.filter((p) => p !== key) : [...plan, key]);
                        }}
                      >
                        {plan.includes(keys.get(task)!) ? tr('tasks.removeFromToday') : tr('tasks.addToToday')}
                      </button>
                    </div>
                    {children.length > 0 && (
                      <small>
                        {tr('tasks.subtask')} {children.filter((t) => t.completed).length} / {children.length}
                      </small>
                    )}
                    {(task.dueDate || task.priority || task.project || task.recurrence) && (
                      <div className="task-meta">
                        {task.dueDate && (
                          <span className={task.dueDate < today && !task.completed ? 'overdue' : ''}>
                            {tr('tasks.due')} {task.dueDate}
                          </span>
                        )}
                        {task.priority && <span>{tr('tasks.priorityValue', { level: uiLabel(priorityLabels[task.priority]) })}</span>}
                        {task.project && <span>{tr('tasks.project')} {task.project}</span>}
                        {task.recurrence && (
                          <span>
                            {tr('interfaceText.taskRecurrence', {period: uiLabel(repeatLabels[task.recurrence.frequency])})}
                            {task.recurrence.generated && ' ' + tr('tasks.nextCreated')}
                          </span>
                        )}
                      </div>
                    )}
                    <button
                      className="task-origin"
                      type="button"
                      disabled={busy || saving}
                      title={task.path + ':' + task.line}
                      onClick={() => open(task)}
                    >
                      {task.inbox ? (
                        <Inbox size={13} aria-hidden="true" />
                      ) : (
                        <FileText size={13} aria-hidden="true" />
                      )}
                      <span>
                        {task.inbox && !multipleInboxes ? tr('tasks.taskInbox') : task.path} {tr('common.line')} {task.line} {tr('common.line2')}
                      </span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  </div>
                  {task.inbox ? (
                    <div className="task-row-actions" aria-label={tr('tasks.inboxTaskActions')}>
                      {task.parent === undefined && !task.recurrence && (
                        <button
                          className="icon-button"
                          title={tr('tasks.addSubtask')}
                          aria-label={tr('tasks.addSubtask') + ' ' + task.text}
                          onClick={() => {
                            startCreate();
                            setDraft({
                              ...emptyDraft,
                              parentTask: { path: task.path, offset: task.offset, revision: task.revision },
                            });
                          }}
                        >
                          <Plus size={15} />
                        </button>
                      )}
                      {canReorder && (
                        <>
                          <button
                            className="icon-button"
                            type="button"
                            title={tr('tasks.moveTaskUp')}
                            aria-label={tr('database.moveUp') + ' ' + task.text}
                            disabled={busy || saving || inboxIndex <= 0}
                            onClick={() => void moveTask(task, { direction: 'up' })}
                          >
                            <ArrowUp size={15} />
                          </button>
                          <button
                            className="icon-button"
                            type="button"
                            title={tr('tasks.moveTaskDown')}
                            aria-label={tr('database.moveDown') + ' ' + task.text}
                            disabled={busy || saving || inboxIndex < 0 || inboxIndex >= siblingCount - 1}
                            onClick={() => void moveTask(task, { direction: 'down' })}
                          >
                            <ArrowDown size={15} />
                          </button>
                        </>
                      )}
                      <button
                        className="icon-button"
                        type="button"
                        title={tr('tasks.editTask')}
                        aria-label={tr('tasks.edit') + ' ' + task.text}
                        disabled={busy || saving}
                        onClick={() => startEdit(task)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        className="icon-button task-delete"
                        type="button"
                        title={tr('tasks.deleteTask')}
                        aria-label={tr('backup.deleted') + ' ' + task.text}
                        disabled={busy || saving}
                        onClick={() => void deleteTask(task)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ) : (
                    canEditNoteTask && (
                      <div className="task-row-actions" aria-label={tr('tasks.noteTaskActions')}>
                        <button
                          className="icon-button"
                          type="button"
                          title={tr('tasks.editNoteTaskInPlace')}
                          aria-label={tr('tasks.edit') + ' ' + task.text}
                          disabled={busy || saving}
                          onClick={() => startEdit(task)}
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                    )
                  )}
                </li>
              );
            }}
          </TaskPages>
          {results.length > limit && (
            <button
              className="button task-more"
              onClick={() => {
                position.current.limit = limit + pageSize;
                setLimit(limit + pageSize);
              }}
            >
              {tr('tasks.loadMoreShowing')} {limit} {tr('tasks.of')} {results.length} {tr('tasks.items')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
