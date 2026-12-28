import { platform as hostPlatform } from '../../../platform/index.ts';
import { identity } from '../../../shared/task-context.ts';
import { useLocal } from '../../lib/local.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TaskDraft, TaskItem } from '../../../shared/contracts.ts';
import { parseTasks } from '../../../shared/task-import.ts';
import { UserFilter, type TaskCenterProps } from './taskModel.ts';

export function useTaskRecords(props: TaskCenterProps) {
  const { root, index } = props;
  const loadId = useRef(0);
  const [all, setRecords] = useState<TaskItem[] | null>(null);
  const [onlyInbox, restrict] = useLocal('task-only:' + root, false);
  const [registered, setRegistered] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    const load = () =>
      hostPlatform.integrations
        .mcp({ op: 'projects' })
        .then((r) => {
          if (active) setRegistered(r.projects ?? []);
        })
        .catch(() => {});
    void load();
    const timer = setInterval(load, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [root]);
  const records = useMemo(() => (onlyInbox ? (all?.filter((t) => t.inbox) ?? null) : all), [onlyInbox, all]);
  const [order, sort] = useLocal('task-order:' + root, '默认');
  const [saved, store] = useLocal<UserFilter[]>('task-saved:' + root, []);
  const [label, typeLabel] = useState(''),
    [planned, showPlan] = useState(false);
  const [report, review] = useState<ReturnType<typeof parseTasks>>();
  const [previous, undo] = useState<TaskDraft>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!index) return;
    let active = true;
    const id = ++loadId.current;
    hostPlatform.tasks
      .tasks(root)
      .then((tasks) => {
        if (!active || id !== loadId.current) return;
        setRecords(tasks);
        setFailed(false);
      })
      .catch(() => {
        if (active && id === loadId.current) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [root, index?.indexing, index?.revision, retry]);

  function predict(task: TaskItem, patch: Partial<TaskItem> | null) {
    ++loadId.current;
    setRecords(
      (old) =>
        old?.flatMap((row) => (identity(row) !== identity(task) ? [row] : patch ? [{ ...row, ...patch }] : [])) ??
        null,
    );
  }
  async function reloadRecords() {
    const id = ++loadId.current;
    try {
      const rows = await hostPlatform.tasks.tasks(root);
      if (id !== loadId.current) return;
      setRecords(rows);
      setFailed(false);
    } catch {
      if (id === loadId.current) setFailed(true);
    }
  }
  return {
    records,
    registered,
    onlyInbox,
    planned,
    order,
    undo,
    predict,
    setRecords,
    all,
    reloadRecords,
    review,
    showPlan,
    failed,
    report,
    restrict,
    sort,
    saved,
    label,
    typeLabel,
    store,
    setFailed,
    setRetry,
    previous,
  };
}
export type TaskRecordsModel = ReturnType<typeof useTaskRecords>;
