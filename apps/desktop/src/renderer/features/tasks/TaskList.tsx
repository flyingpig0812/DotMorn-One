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
          <p role="alert">无法读取任务列表。</p>
          <button
            className="button"
            onClick={() => {
              setFailed(false);
              setRecords(null);
              setRetry((old) => old + 1);
            }}
          >
            重试
          </button>
        </div>
      ) : !records ? (
        <p className="task-empty">正在读取任务列表…</p>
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
              <p>收件箱还是空的</p>
              <button className="button" type="button" disabled={busy || saving} onClick={startCreate}>
                <Plus size={15} /> 新建第一个任务
              </button>
            </>
          ) : source === 'notes' && !sources.length ? (
            <>
              <FileText size={30} aria-hidden="true" />
              <p>
                在笔记中输入 <code>- [ ] 待办内容</code>，保存后会显示在这里。
              </p>
            </>
          ) : (
            <p>没有符合当前筛选条件的任务。</p>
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
                      aria-label={'选择 ' + task.text}
                      checked={selected.includes(id)}
                      onChange={(e) =>
                        select(e.target.checked ? [...selected, id] : selected.filter((v) => v !== id))
                      }
                    />
                  )}
                  {canReorder && task.inbox && (
                    <span
                      className="task-drag-handle"
                      title="拖动排序"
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
                      (task.inbox && !multipleInboxes ? '任务收件箱' : task.path) +
                      '第 ' +
                      task.line +
                      ' 行'
                    }
                    onChange={(event) => change(task, event.target.checked)}
                  />
                  <div className="task-detail">
                    {parent && !results.includes(parent) && <small>父任务 · {parent.text}</small>}
                    <div className="task-text">{task.text}</div>
                    <div className="task-writeback">
                      <small title={task.path}>
                        {task.inbox ? '独立任务' : '笔记待办'} · 写回 {task.path} 第 {task.line} 行
                      </small>
                      <button
                        className="button"
                        title="仅保存在本机，不修改截止日期"
                        onClick={() => {
                          const key = keys.get(task)!;
                          updatePlan(plan.includes(key) ? plan.filter((p) => p !== key) : [...plan, key]);
                        }}
                      >
                        {plan.includes(keys.get(task)!) ? '移出今天计划' : '加入今天计划'}
                      </button>
                    </div>
                    {children.length > 0 && (
                      <small>
                        子任务 {children.filter((t) => t.completed).length} / {children.length}
                      </small>
                    )}
                    {(task.dueDate || task.priority || task.project || task.recurrence) && (
                      <div className="task-meta">
                        {task.dueDate && (
                          <span className={task.dueDate < today && !task.completed ? 'overdue' : ''}>
                            到期 {task.dueDate}
                          </span>
                        )}
                        {task.priority && <span>优先级 {priorityLabels[task.priority]}</span>}
                        {task.project && <span>项目 {task.project}</span>}
                        {task.recurrence && (
                          <span>
                            {repeatLabels[task.recurrence.frequency]}重复
                            {task.recurrence.generated && ' · 已生成下次'}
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
                        {task.inbox && !multipleInboxes ? '任务收件箱' : task.path} · 第 {task.line} 行
                      </span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  </div>
                  {task.inbox ? (
                    <div className="task-row-actions" aria-label="收件箱任务操作">
                      {task.parent === undefined && !task.recurrence && (
                        <button
                          className="icon-button"
                          title="添加子任务"
                          aria-label={'添加子任务 ' + task.text}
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
                            title="上移任务"
                            aria-label={'上移 ' + task.text}
                            disabled={busy || saving || inboxIndex <= 0}
                            onClick={() => void moveTask(task, { direction: 'up' })}
                          >
                            <ArrowUp size={15} />
                          </button>
                          <button
                            className="icon-button"
                            type="button"
                            title="下移任务"
                            aria-label={'下移 ' + task.text}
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
                        title="编辑任务"
                        aria-label={'编辑 ' + task.text}
                        disabled={busy || saving}
                        onClick={() => startEdit(task)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        className="icon-button task-delete"
                        type="button"
                        title="删除任务"
                        aria-label={'删除 ' + task.text}
                        disabled={busy || saving}
                        onClick={() => void deleteTask(task)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ) : (
                    canEditNoteTask && (
                      <div className="task-row-actions" aria-label="笔记任务操作">
                        <button
                          className="icon-button"
                          type="button"
                          title="编辑笔记任务（保留原文位置）"
                          aria-label={'编辑 ' + task.text}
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
              加载更多（已显示 {limit} 项，共 {results.length} 项）
            </button>
          )}
        </div>
      )}
    </>
  );
}
