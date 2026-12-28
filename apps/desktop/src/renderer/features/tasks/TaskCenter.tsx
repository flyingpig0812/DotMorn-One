import { lazy, Suspense } from 'react';
import { ChartNoAxesCombined } from 'lucide-react';
import { identity } from '../../../shared/task-context.ts';
import { BatchBar } from './TaskViews.tsx';
import { createPortal } from 'react-dom';
import { RailAction } from '../workspace/WorkspaceNavigation.tsx';
import { TaskSidebar } from './TaskSidebar.tsx';
import { List, CalendarDays, Columns3, Bell, Keyboard, Plus, Upload } from 'lucide-react';
import { inboxSource } from '../../../shared/task-view.ts';
import { type TaskCenterProps } from './taskModel.ts';
import { useTaskRecords } from './useTaskRecords.ts';
import { useTaskFilters } from './useTaskFilters.ts';
import { useTaskForm } from './useTaskForm.ts';
import { useTaskDrag } from './useTaskDrag.ts';
import { useTaskReminders } from './useTaskReminders.ts';
import { useTaskTransfer } from './useTaskTransfer.ts';
import { useTaskActions } from './useTaskActions.ts';
import { TaskPreferences } from './TaskPreferences.tsx';
import { TaskFilters } from './TaskFilters.tsx';
import { TaskList } from './TaskList.tsx';
import { TaskForm } from './TaskForm.tsx';

const Statistics = lazy(() => import('../statistics/Statistics.tsx'));
export function TaskCenter(props: TaskCenterProps) {
  const taskRecordsModel = useTaskRecords(props);
  const taskFiltersModel = useTaskFilters(props, taskRecordsModel);
  const taskFormModel = useTaskForm(props, taskRecordsModel, taskFiltersModel);
  const taskDragModel = useTaskDrag(taskFormModel, props, taskFiltersModel, taskRecordsModel);
  const taskRemindersModel = useTaskReminders(props, taskFormModel);
  const taskTransferModel = useTaskTransfer(taskFiltersModel, taskFormModel, taskRecordsModel, props);
  const taskActionsModel = useTaskActions(taskFormModel, taskFiltersModel, taskRecordsModel, props);
  const {
    stats,
    showStats,
    today,
    results,
    completed,
    section,
    project,
    kind,
    style,
    multi,
    batch,
    select,
    source,
    multipleInboxes,
    inboxCompleted,
    selected,
    limit,
  } = taskFiltersModel;
  const { sidebarHost, view, toolsHost, busy, reminderSettings, root, index, open, statsHost } = props;
  const { registered, onlyInbox, records, showPlan, failed, reloadRecords, all, planned } = taskRecordsModel;
  const { chooseView } = taskDragModel;
  const { saving, startCreate, notice } = taskFormModel;
  const {
    notificationBusy,
    reminderDraft,
    setQuickAddDraft,
    setReminderDraft,
    quickAddDraft,
    toggleQuickAddPanel,
  } = taskRemindersModel;
  const { setIoOpen, ioOpen } = taskTransferModel;
  const { clearDone, finish } = taskActionsModel;
  return (
    <section className={stats ? 'task-center st-host' : 'task-center'} aria-label="任务清单">
      {/* 侧栏、菜单和统计共用这一份任务快照，不额外读取笔记库。 */}
      {sidebarHost &&
        createPortal(
          <TaskSidebar
            stats={stats}
            statistics={() => showStats(true)}
            registered={registered}
            onlyInbox={onlyInbox}
            records={records}
            today={today}
            view={view}
            choose={(t) => {
              showStats(false);
              showPlan(false);
              chooseView(t);
            }}
          />,
          sidebarHost,
        )}
      {toolsHost &&
        createPortal(
          <>
            <RailAction
              icon={ChartNoAxesCombined}
              label="统计"
              selected={stats}
              onClick={() => showStats(!stats)}
            />
            {!stats && (
              <>
                <RailAction icon={Plus} label="新建任务" disabled={busy || saving} onClick={startCreate} />
                <RailAction
                  icon={Bell}
                  label="到期提醒"
                  disabled={!reminderSettings || busy || saving || notificationBusy}
                  expanded={!!reminderDraft}
                  onClick={() => {
                    setQuickAddDraft(null);
                    setIoOpen(false);
                    setReminderDraft(reminderDraft ? null : reminderSettings);
                  }}
                />
                <RailAction
                  icon={Upload}
                  label="导入导出"
                  disabled={busy || saving}
                  expanded={ioOpen}
                  onClick={() => {
                    setQuickAddDraft(null);
                    setReminderDraft(null);
                    setIoOpen((old) => !old);
                  }}
                />
                <RailAction
                  icon={Keyboard}
                  label="全局快录"
                  disabled={busy || saving}
                  expanded={!!quickAddDraft}
                  onClick={() => {
                    setIoOpen(false);
                    setReminderDraft(null);
                    void toggleQuickAddPanel();
                  }}
                />
              </>
            )}
          </>,
          toolsHost,
        )}
      {stats && failed && (
        <p role="alert">
          任务列表读取失败。<button onClick={() => void reloadRecords()}>重试</button>
        </p>
      )}
      {stats ? (
        <Suspense fallback={<p>正在加载统计数据…</p>}>
          <Statistics
            root={root}
            tasks={all}
            today={today}
            busy={busy || saving}
            indexing={!!index?.indexing}
            create={startCreate}
            open={open}
            back={() => showStats(false)}
          />
        </Suspense>
      ) : (
        <>
          {statsHost &&
            records &&
            createPortal(
              <>
                <span>当前视图 {results.length} 项</span>
                <span>未完成 {results.length - completed} 项</span>
                <span>已完成 {completed} 项</span>
              </>,
              statsHost,
            )}
          <header className="task-header">
            <div className="task-title">
              <h1 title={section === '项目' ? project : section}>
                {planned ? '计划今天做' : section === '项目' ? project : section}
              </h1>
              {records && (
                <span className="task-result-count" aria-live="polite">
                  {results.length} 项
                </span>
              )}
            </div>
            <div className="task-header-actions">
              <div className="segmented task-view-picker" role="group" aria-label="任务视图">
                {(
                  [
                    ['列表', List],
                    ['月历', CalendarDays],
                    ['看板', Columns3],
                  ] as const
                ).map(([v, Icon]) => (
                  <button
                    key={v}
                    aria-pressed={kind === v}
                    onClick={() => {
                      style(v);
                      multi(false);
                    }}
                  >
                    <Icon size={14} aria-hidden="true" />
                    {v}
                  </button>
                ))}
              </div>
              {kind === '列表' && (
                <button
                  className="button"
                  onClick={() => {
                    multi(!batch);
                    select([]);
                  }}
                >
                  {batch ? '退出多选' : '批量处理'}
                </button>
              )}
              {source === inboxSource && (
                <button
                  className="button task-clear"
                  type="button"
                  disabled={busy || saving || multipleInboxes || !inboxCompleted.length}
                  title={multipleInboxes ? '检测到两个收件箱，请按任务多选处理' : '只清理任务收件箱中的已完成任务'}
                  onClick={() => void clearDone()}
                >
                  清理已完成
                </button>
              )}
              <button
                className="button primary task-create"
                type="button"
                disabled={busy || saving}
                onClick={startCreate}
              >
                <Plus size={15} aria-hidden="true" /> 新建任务
              </button>
            </div>
          </header>

          <TaskPreferences
            taskRemindersModel={taskRemindersModel}
            props={props}
            taskTransferModel={taskTransferModel}
            taskFiltersModel={taskFiltersModel}
            taskRecordsModel={taskRecordsModel}
            taskFormModel={taskFormModel}
          />
          <TaskFilters
            taskRecordsModel={taskRecordsModel}
            taskFiltersModel={taskFiltersModel}
            taskDragModel={taskDragModel}
            props={props}
          />
          {batch && (
            <BatchBar
              root={root}
              items={results.filter((t) => selected.includes(identity(t)))}
              visible={results.slice(0, limit)}
              select={select}
              disabled={saving || busy}
              finish={finish}
            />
          )}
          {index?.skipped ? <p className="task-hint">有 {index.skipped} 篇笔记暂时无法读取。</p> : null}
          {notice && (
            <p className="task-hint" role="status">
              {notice}
            </p>
          )}
          {failed && records && (
            <p role="alert">
              暂时无法刷新，保留上次任务。<button onClick={() => void reloadRecords()}>重试</button>
            </p>
          )}
          {index?.indexing && <p role="status">索引尚未完成，任务列表可能不完整。</p>}
          <TaskList
            taskRecordsModel={taskRecordsModel}
            taskFiltersModel={taskFiltersModel}
            props={props}
            taskFormModel={taskFormModel}
            taskActionsModel={taskActionsModel}
            taskDragModel={taskDragModel}
          />
        </>
      )}
      <TaskForm
        taskFormModel={taskFormModel}
        props={props}
        taskRecordsModel={taskRecordsModel}
        taskFiltersModel={taskFiltersModel}
      />
    </section>
  );
}
