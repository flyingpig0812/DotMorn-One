import { weekday } from '../../../i18n/format.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { priorityLabels } from './taskModel.ts';
import { TaskPages } from './TaskPages.tsx';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useRef, useState } from 'react';
import type { TaskItem, BatchTaskOp, BatchTaskResult } from '../../../shared/contracts.ts';
import { nextTaskDate } from '../../../shared/task-recurrence.ts';
import { calendarDate } from '../../../shared/task-view.ts';
import { useLocal } from '../../lib/local.ts';

import { identity, type taskContext } from '../../../shared/task-context.ts';
const operations = [
  ['completed', '完成或重开'],
  ['dueDate', '截止日期'],
  ['priority', '优先级'],
  ['project', '项目'],
  ['delete', '删除收件箱任务'],
] as const;
export function BatchBar({
  items,
  visible,
  root,
  select,
  finish,
  disabled,
}: {
  items: TaskItem[];
  visible: TaskItem[];
  root: string;
  select: (ids: string[]) => void;
  finish: (message: string) => Promise<void>;
  disabled: boolean;
}) {
  const [op, action] = useState<BatchTaskOp>({ field: 'completed', value: 'yes' });
  const [plan, review] = useState<BatchTaskResult>(),
    [err, error] = useState(''),
    [waiting, wait] = useState(false);
  const ids = items.map(identity).join('|');
  useEffect(() => {
    review(undefined);
    error('');
  }, [ids, op]);
  async function send(apply = false) {
    if (waiting || disabled) return;
    wait(true);
    error('');
    const token = plan?.token;
    try {
      const result = await hostPlatform.tasks.batchTasks(
        root,
        items.map(({ offset, path, revision }) => ({ offset, path, revision })),
        op,
        apply ? token : undefined,
      );
      if (!apply) {
        review(result);
        return;
      }
      const separator = tr('common.listSeparator');
      const done = result.done.join(separator) || '—';
      await finish(
        result.failed
          ? tr('tasks.batchStopped', { done, failed: result.failed, remaining: result.remaining.join(separator) || '—' })
          : tr('tasks.batchDone', { done }),
      );
    } catch (e) {
      review(undefined);
      error(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="batch-controls">
      <div className="inline-fields">
        <button className="button" onClick={() => select(visible.map(identity))}>
          {tr('tasks.selectVisible')}
        </button>
        <span>
          {tr('tasks.selectionSummary', { tasks: items.length, files: new Set(items.map((t) => t.path)).size })}
        </span>
        <select
          className="field"
          aria-label={tr('tasks.bulkActions2')}
          value={op.field}
          onChange={(e) =>
            action({
              field: e.target.value as BatchTaskOp['field'],
              value: e.target.value === 'completed' ? 'yes' : '',
            })
          }
        >
          {operations.map(([k, n]) => (
            <option key={k} value={k}>
              {uiLabel(n)}
            </option>
          ))}
        </select>
        {op.field === 'completed' || op.field === 'priority' ? (
          <select
            className="field"
            aria-label={tr('tasks.targetValue')}
            value={op.value}
            onChange={(e) => action({ ...op, value: e.target.value })}
          >
            {(op.field === 'completed'
              ? [
                  ['yes', '标为完成'],
                  ['no', '重新打开'],
                ]
              : [['', '清除'], ...Object.entries(priorityLabels)]
            ).map(([v, s]) => (
              <option key={v} value={v}>
                {uiLabel(s)}
              </option>
            ))}
          </select>
        ) : (
          op.field !== 'delete' && (
            <input
              className="field"
              type={op.field === 'dueDate' ? 'date' : 'text'}
              placeholder={tr('tasks.leaveBlankToClear')}
              value={op.value}
              onChange={(e) => action({ ...op, value: e.target.value })}
            />
          )
        )}
        <button className="button" disabled={disabled || waiting || !items.length} onClick={() => void send()}>
          {tr('tasks.previewDiff')}
        </button>
      </div>
      {err && <p role="alert">{uiMessage(err)}</p>}
      {plan && (
        <div className="modal-layer">
          <section className="modal prefs" role="dialog" aria-modal="true" aria-label={tr('tasks.previewTaskChanges')}>
            <strong>
              {tr('tasks.previewChanges')} {tr('tasks.selectionSummary', { tasks: items.length, files: plan.remaining.length })}
            </strong>
            <pre className="template-preview">
              {plan.preview
                .map((diff) =>
                  op.field === 'delete' ? diff.replace(/\n\+ 移除$/, '\n+ ' + tr('tasks.removedInPreview')) : diff,
                )
                .join('\n\n')}
            </pre>
            <div className="modal-actions">
              <button className="button" disabled={waiting} onClick={() => review(undefined)}>
                {tr('common.cancel')}
              </button>
              <button className="button primary" disabled={waiting || disabled} onClick={() => void send(true)}>
                {op.field === 'delete' ? tr('tasks.confirmDelete') : tr('tasks.confirmApply')}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export function TaskViews({
  kind,
  context,
  tasks,
  root,
  projects,
  change,
  edit,
  open,
  create,
  disabled,
  today,
  finish,
}: {
  context: ReturnType<typeof taskContext>;
  kind: string;
  tasks: TaskItem[];
  root: string;
  projects: string[];
  today: string;
  disabled: boolean;
  change: (t: TaskItem, v: boolean) => void;
  open: (t: TaskItem) => void;
  edit: (t: TaskItem) => void;
  create: (date: string) => void;
  finish: (m: string) => Promise<void>;
}) {
  const [day, setDay] = useState(today),
    [month, show] = useState(today.slice(0, 7));
  const preferredDay = useRef(Number(today.slice(-2)));
  const [byProject, group] = useLocal('board:' + root, false);
  const drag = useRef<TaskItem | null>(null);
  const [year, m] = month.split('-').map(Number);
  const iso = (date: Date) => date.toLocaleDateString('sv-SE');
  const date = (d: number) => iso(new Date(year, m - 1, d, 12));
  function choose(value: string) {
    preferredDay.current = value ? Number(value.slice(-2)) : 1;
    setDay(value);
  }
  function turn(delta: number) {
    const selected = calendarDate(month, delta, preferredDay.current);
    show(selected.slice(0, 7));
    setDay(selected);
  }
  function target(field: 'dueDate' | 'project' | 'completed', value: string) {
    return {
      onDragOver: (e: React.DragEvent) => {
        if (drag.current) e.preventDefault();
      },
      onDrop: async (e: React.DragEvent) => {
        e.preventDefault();
        const t = drag.current;
        drag.current = null;
        if (!t || disabled || !tasks.includes(t)) return;
        if (field === 'completed') {
          if (t.completed !== (value === 'yes')) change(t, value === 'yes');
          return;
        }
        if (t.recurrence && field === 'dueDate') {
          if (!value) {
            await finish('重复任务必须保留截止日。');
            return;
          }
          const next = nextTaskDate(value, today, { ...t.recurrence, anchorDay: +value.slice(-2) });
          if (!confirm(tr('tasks.rescheduleTo') + ' ' + value + tr('tasks.nextOccurrence') + ' ' + (next ?? tr('tasks.outOfRange')) + tr('tasks.continue')))
            return;
        }
        try {
          const op = { field, value },
            list = [{ path: t.path, offset: t.offset, revision: t.revision }];
          const plan = await hostPlatform.tasks.batchTasks(root, list, op);
          const done = await hostPlatform.tasks.batchTasks(root, list, op, plan.token);
          await finish(done.failed || '已更新 ' + t.text);
        } catch (e) {
          await finish(String(e));
        }
      },
    };
  }
  function card(t: TaskItem) {
    const parent = context.parentOf(t),
      children = context.childrenOf(t);
    const progress = children.filter((item) => item.completed).length;
    return (
      <article
        className={'task-card' + (t.completed ? ' done' : '')}
        key={identity(t)}
        draggable={!disabled}
        onDragStart={(e) => {
          drag.current = t;
          e.dataTransfer.setData('text/plain', t.text);
        }}
        onDragEnd={() => (drag.current = null)}
      >
        <label>
          <input
            type="checkbox"
            disabled={disabled}
            checked={t.completed}
            onChange={() => change(t, !t.completed)}
          />
          {t.text}
        </label>
        {parent && (
          <small className="card-parent" title={parent.path + ' ' + tr('common.line') + ' ' + parent.line + ' ' + tr('common.line2')}>
            {tr('tasks.parent')} {parent.text}
          </small>
        )}
        {children.length > 0 && (
          <small>
            {tr('tasks.subtask')} {progress} / {children.length}{' '}
            <progress max={children.length} value={progress} aria-label={tr('tasks.subtaskProgress')} />
          </small>
        )}
        {(t.dueDate || t.priority || t.project) && (
          <div className="card-chips">
            {t.dueDate && <span className={t.dueDate < today && !t.completed ? 'overdue' : ''}>{t.dueDate}</span>}
            {t.priority && (
              <span data-priority={t.priority}>
                {tr('tasks.priorityValue', { level: uiLabel(priorityLabels[t.priority]) })}
              </span>
            )}
            {t.project && <span title={t.project}>{t.project}</span>}
          </div>
        )}
        <div className="card-actions">
          <button title={t.path + ' ' + tr('common.line') + ' ' + t.line + ' ' + tr('common.line2')} onClick={() => open(t)}>
            {tr('tasks.viewSource')}
          </button>
          {t.editable !== false ? (
            <button disabled={disabled} onClick={() => edit(t)}>
              {tr('tasks.edit')}
            </button>
          ) : (
            <small>{tr('tasks.complexFormatEditInSource')}</small>
          )}
        </div>
      </article>
    );
  }
  if (kind === '看板') {
    const columns = new Map<string, TaskItem[]>();
    for (const task of tasks) {
      const key = byProject ? (task.project ?? '') : task.completed ? 'yes' : 'no';
      const group = columns.get(key) ?? [];
      group.push(task);
      columns.set(key, group);
    }
    return (
      <div className="board-wrap">
        <select
          className="field"
          aria-label={tr('tasks.boardGrouping')}
          value={byProject ? 'project' : 'status'}
          onChange={(e) => group(e.target.value === 'project')}
        >
          <option value="status">{tr('tasks.byStatus')}</option>
          <option value="project">{tr('tasks.byProject')}</option>
        </select>
        <div className="task-board">
          {(byProject ? ['', ...projects] : ['no', 'yes']).map((key) => {
            const rows = columns.get(key) ?? [];
            return (
              <section
                key={key}
                className={rows.length ? '' : 'empty-column'}
                {...target(byProject ? 'project' : 'completed', key)}
              >
                <strong>
                  {byProject ? key || tr('tasks.noProject') : key === 'yes' ? tr('background.completed') : tr('tasks.incomplete')} · {rows.length}
                </strong>
                {rows.length ? (
                  <TaskPages items={rows}>{card}</TaskPages>
                ) : (
                  <div className="drop-hint">{tr('tasks.dropTasksHere')}</div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    );
  }
  const first = (new Date(year, m - 1, 1).getDay() + 6) % 7;
  const groups = new Map<string, TaskItem[]>();
  for (const t of tasks) {
    const key = t.dueDate || '';
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  return (
    <div className="board-wrap">
      <div className="inline-fields">
        <strong>{month}</strong>
        <button className="button" onClick={() => turn(-1)}>
          {tr('tasks.previousMonth')}
        </button>
        <button
          className="button"
          onClick={() => {
            show(today.slice(0, 7));
            choose(today);
          }}
        >
          {tr('tasks.today')}
        </button>
        <button className="button" onClick={() => turn(1)}>
          {tr('tasks.nextMonth')}
        </button>
        <button className="button" {...target('dueDate', '')} onClick={() => choose('')}>
          {tr('tasks.unscheduled')} {groups.get('')?.length ?? 0}
        </button>
      </div>
      <div className="month-grid">
        {[1, 2, 3, 4, 5, 6, 0].map((v) => (
          <small key={v}>{weekday(v)}</small>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const d = date(i - first + 1),
            rows = groups.get(d) ?? [];
          return (
            <div
              key={d}
              className={d === day ? 'chosen' : d.slice(0, 7) !== month ? 'off' : ''}
              {...target('dueDate', d)}
            >
              <button aria-label={d} onClick={() => choose(d)} onDoubleClick={() => create(d)}>
                {+d.slice(-2)} {d === today ? tr('tasks.today') : ''}
                {rows.length > 0 && <b>{rows.length}</b>}
              </button>
              {rows.slice(0, 2).map((t) => (
                <button
                  draggable
                  key={identity(t)}
                  title={t.text}
                  onClick={() => choose(d)}
                  onDragStart={(e) => {
                    drag.current = t;
                    e.dataTransfer.setData('text/plain', t.text);
                  }}
                  onDragEnd={() => (drag.current = null)}
                >
                  {t.text}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <div className="inline-fields">
        <strong>
          {day || tr('tasks.unscheduled2')} · {tr('common.items', {count: groups.get(day)?.length ?? 0})}
        </strong>
        <button className="button" onClick={() => create(day)}>
          {tr('tasks.newTaskHere')}
        </button>
      </div>
      <TaskPages items={groups.get(day) ?? []}>{card}</TaskPages>
    </div>
  );
}
