import { X } from 'lucide-react';
import type { TaskPriority, TaskRepeat } from '../../../shared/contracts.ts';
import { priorityLabels, repeatLabels, type TaskCenterProps } from './taskModel.ts';
import type { TaskFormModel } from './useTaskForm.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';
import type { TaskFiltersModel } from './useTaskFilters.ts';

type Props = {
  taskFormModel: TaskFormModel;
  props: TaskCenterProps;
  taskRecordsModel: TaskRecordsModel;
  taskFiltersModel: TaskFiltersModel;
};
export function TaskForm({ taskFormModel, props, taskRecordsModel, taskFiltersModel }: Props) {
  const {
    form,
    closeForm,
    saveForm,
    draft,
    saving,
    awaitingFocus,
    textInput,
    setDraft,
    quick,
    setMoreOptions,
    moreOptions,
    notice,
  } = taskFormModel;
  const { busy } = props;
  const { undo, previous } = taskRecordsModel;
  const { childrenOf } = taskFiltersModel;
  return (
    <>
      {form && (
        <div
          className="task-dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeForm();
          }}
        >
          <form
            className="task-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="task-dialog-title"
            onSubmit={(event) => {
              event.preventDefault();
              void saveForm();
            }}
          >
            <header className="task-dialog-header">
              <h2 id="task-dialog-title">
                {form.kind === 'edit'
                  ? form.task.inbox
                    ? '编辑任务'
                    : '编辑笔记任务'
                  : draft.parentTask
                    ? '添加子任务'
                    : '新建任务'}
              </h2>
              <button
                className="icon-button"
                type="button"
                aria-label="关闭"
                disabled={saving || busy}
                onClick={closeForm}
              >
                <X size={16} />
              </button>
            </header>
            <label className="task-form-field">
              {awaitingFocus && (
                <span role="status" data-quick-add-focus="">
                  窗口尚未获得焦点，点击输入框继续录入。
                </span>
              )}
              <span>
                任务内容 <b aria-hidden="true">*</b>
              </span>
              <input
                ref={textInput}
                type="text"
                maxLength={500}
                value={draft.text}
                readOnly={saving || busy}
                placeholder="输入任务内容，按 Enter 保存"
                onChange={(event) => setDraft((old) => ({ ...old, text: event.target.value }))}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    closeForm();
                  }
                }}
              />
            </label>
            {form.kind === 'new' && (
              <div className="task-quick-hint">
                <small>例如　准备上线 2027-06-01 #发布 !高</small>
                {quick && (
                  <button
                    className="button"
                    type="button"
                    onClick={() => {
                      undo(draft);
                      setDraft(quick);
                      setMoreOptions(true);
                    }}
                  >
                    应用识别 · {quick.dueDate} {quick.project} {quick.priority && priorityLabels[quick.priority]}
                  </button>
                )}
                {!quick && /\d{1,2}[/月]\d{1,2}/.test(draft.text) && <small>日期不明确，保留原文</small>}
                {previous && (
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      setDraft(previous);
                      undo(undefined);
                    }}
                  >
                    撤回识别
                  </button>
                )}
              </div>
            )}
            <button
              className="task-options-toggle"
              type="button"
              aria-expanded={moreOptions}
              disabled={saving || busy}
              onClick={() => setMoreOptions((old) => !old)}
            >
              {moreOptions ? '收起选项　⌃' : '更多选项　⌄'}
            </button>
            {moreOptions && (
              <div className="task-form-options">
                <label className="task-form-field">
                  <span>截止日期</span>
                  <input
                    type="date"
                    value={draft.dueDate ?? ''}
                    readOnly={saving || busy}
                    onChange={(event) => setDraft((old) => ({ ...old, dueDate: event.target.value || null }))}
                  />
                </label>
                <label className="task-form-field">
                  <span>重复频率</span>
                  <select
                    aria-label="重复频率"
                    value={draft.repeat ?? ''}
                    disabled={
                      saving ||
                      busy ||
                      !!draft.parentTask ||
                      (form.kind === 'edit' &&
                        (!!form.task.recurrence?.generated ||
                          !!form.task.parent ||
                          !!childrenOf(form.task).length))
                    }
                    onChange={(event) =>
                      setDraft((old) => ({ ...old, repeat: (event.target.value || null) as TaskRepeat | null }))
                    }
                  >
                    <option value="">不重复</option>
                    {Object.entries(repeatLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {form.kind === 'edit' && form.task.recurrence?.generated && (
                    <span>请在下次任务中调整重复规则。</span>
                  )}
                </label>
                <label className="task-form-field">
                  <span>优先级</span>
                  <select
                    value={draft.priority ?? ''}
                    disabled={saving || busy}
                    onChange={(event) =>
                      setDraft((old) => ({
                        ...old,
                        priority: (event.target.value || null) as TaskPriority | null,
                      }))
                    }
                  >
                    <option value="">未设置</option>
                    {Object.entries(priorityLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="task-form-field">
                  <span>项目</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={draft.project ?? ''}
                    readOnly={saving || busy}
                    placeholder="输入项目标记"
                    onChange={(event) => setDraft((old) => ({ ...old, project: event.target.value || null }))}
                  />
                </label>
              </div>
            )}
            <p className="task-dialog-note">
              {form.kind === 'edit' && !form.task.inbox
                ? `原位保存到 ${form.task.path} 第 ${form.task.line} 行，保留原有缩进与列表符号`
                : '保存到任务收件箱 Markdown · 同步方式由当前笔记库设置决定'}
            </p>
            {notice && (
              <p className="task-dialog-error" role="alert">
                {notice}
              </p>
            )}
            {!notice && !saving && form.kind === 'new' && form.continued && (
              <p className="task-dialog-note" role="status">
                已保存，可以继续录入。
              </p>
            )}
            <footer className="task-dialog-footer">
              <button className="button" type="button" disabled={saving || busy} onClick={closeForm}>
                取消
              </button>
              {form.kind === 'new' && (
                <button
                  className="button"
                  type="button"
                  disabled={saving || busy}
                  onClick={() => void saveForm(true)}
                >
                  保存并继续
                </button>
              )}
              <button className="button task-create" type="submit" disabled={saving || busy}>
                {saving ? '正在保存…' : '保存任务'}
              </button>
            </footer>
          </form>
        </div>
      )}
    </>
  );
}
