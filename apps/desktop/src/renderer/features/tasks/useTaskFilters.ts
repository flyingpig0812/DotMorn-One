import { taskContext, distinctTasks } from '../../../shared/task-context.ts';
import { useLocal } from '../../lib/local.ts';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TaskItem } from '../../../shared/contracts.ts';
import { inboxSource } from '../../../shared/task-view.ts';
import { canOrderInbox, filterTasks, taskSection } from '../../../shared/task-view.ts';
import { pageSize, todayKeys, type TaskCenterProps } from './taskModel.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';

export function useTaskFilters(props: TaskCenterProps, taskRecordsModel: TaskRecordsModel) {
  const { view, position, root, changeView } = props;
  const { records, registered, onlyInbox, planned, order } = taskRecordsModel;
  const [stats, showStats] = useState(false);
  const { filter, query, source, project, priority: priorityFilter } = view;
  const [limit, setLimit] = useState(() => position.current.limit || pageSize);
  const scroll = useRef<HTMLDivElement>(null);
  const section = taskSection(view);

  const sources = useMemo(
    () => [...new Set(records?.filter((task) => !task.inbox).map((task) => task.path))],
    [records],
  );
  const projects = useMemo(
    () =>
      [
        ...new Set([
          ...registered,
          ...(records ?? []).flatMap((record) => (record.project ? [record.project] : [])),
        ]),
      ].sort(),
    [records, registered],
  );
  const today = new Date().toLocaleDateString('sv-SE');
  const [, updateToday] = useState(today);
  useEffect(() => {
    const timer = setInterval(() => updateToday(new Date().toLocaleDateString('sv-SE')), 15000);
    return () => clearInterval(timer);
  }, []);
  const [plan, updatePlan] = useLocal<string[]>('planned:' + today + ':' + root, []);
  const keys = useMemo(() => todayKeys(records ?? []), [records]);
  useEffect(() => {
    if (onlyInbox && view.source && view.source !== inboxSource) changeView({ ...view, source: inboxSource });
  }, [onlyInbox, view]);
  const context = useMemo(() => taskContext(records ?? []), [records]);
  const inboxTasks = useMemo(() => records?.filter((record) => record.inbox) ?? [], [records]);
  const multipleInboxes = new Set(inboxTasks.map((t) => t.path)).size > 1;
  const inboxCompleted = useMemo(
    () => inboxTasks.filter((t) => t.completed && !context.childrenOf(t).some((c) => !c.completed)),
    [inboxTasks, context],
  );
  const siblingPositions = useMemo(() => {
    const groups = new Map<string, TaskItem[]>(),
      positions = new Map<TaskItem, { index: number; length: number }>();
    for (const t of inboxTasks) {
      const key = JSON.stringify([t.path, t.parent]);
      const list = groups.get(key) ?? [];
      list.push(t);
      groups.set(key, list);
    }
    for (const rows of groups.values())
      rows.forEach((t, index) => positions.set(t, { index, length: rows.length }));
    return positions;
  }, [inboxTasks]);
  const inboxRevision = inboxTasks[0]?.revision;
  const results = useMemo(() => {
    const chosen = new Set(plan);
    const list = distinctTasks(filterTasks(records ?? [], view, today)).filter(
      (t) => !planned || chosen.has(keys.get(t)!),
    );
    if (order === '日期') list.sort((a, b) => (a.dueDate ?? 'z').localeCompare(b.dueDate ?? 'z'));
    if (order === '优先级') {
      const rank = ['high', 'medium', 'low', ''];
      list.sort((a, b) => rank.indexOf(a.priority ?? '') - rank.indexOf(b.priority ?? ''));
    }
    return list;
  }, [records, view, today, planned, plan, keys, order]);
  const completed = useMemo(() => results.filter((t) => t.completed).length, [results]);
  const [kind, style] = useLocal('task-view:' + root, '列表');
  const [batch, multi] = useState(false),
    [selected, select] = useState<string[]>([]);
  useEffect(() => {
    select([]);
  }, [view, root, kind, records]);
  const { childrenOf, parentOf } = context;
  const canReorder = !planned && order === '默认' && !multipleInboxes && canOrderInbox(view);

  // 切换分类或从提醒进入时清空分页。返回同一视图时等数据到齐，再恢复列表位置。
  useLayoutEffect(() => {
    setLimit(position.current.limit || pageSize);
    if (scroll.current) scroll.current.scrollTop = position.current.scroll;
  }, [view, !!records, position, stats]);
  return {
    canReorder,
    inboxRevision,
    results,
    today,
    inboxTasks,
    select,
    multi,
    childrenOf,
    multipleInboxes,
    inboxCompleted,
    stats,
    showStats,
    completed,
    section,
    project,
    kind,
    style,
    batch,
    source,
    selected,
    limit,
    filter,
    query,
    sources,
    projects,
    priorityFilter,
    context,
    scroll,
    parentOf,
    siblingPositions,
    keys,
    updatePlan,
    plan,
    setLimit,
  };
}
export type TaskFiltersModel = ReturnType<typeof useTaskFilters>;
