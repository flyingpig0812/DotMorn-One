import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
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
                    ? tr('tasks.editTask')
                    : tr('tasks.editNoteTask')
                  : draft.parentTask
                    ? tr('tasks.addSubtask')
                    : tr('tasks.newTask')}
              </h2>
              <button
                className="icon-button"
                type="button"
                aria-label={tr('files.close')}
                disabled={saving || busy}
                onClick={closeForm}
              >
                <X size={16} />
              </button>
            </header>
            <label className="task-form-field">
              {awaitingFocus && (
                <span role="status" data-quick-add-focus="">
                  {tr('tasks.windowIsNotFocusedClickTheField')}
                </span>
              )}
              <span>
                {tr('tasks.taskDescription')} <b aria-hidden="true">*</b>
              </span>
              <input
                ref={textInput}
                type="text"
                maxLength={500}
                value={draft.text}
                readOnly={saving || busy}
                placeholder={tr('tasks.enterATaskAndPressEnterTo')}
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
                <small>{tr('tasks.eGPrepareLaunch20270601')}</small>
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
                    {tr('tasks.applySuggestions')} {quick.dueDate} {quick.project} {quick.priority && uiLabel(priorityLabels[quick.priority])}
                  </button>
                )}
                {!quick && /\d{1,2}[/月]\d{1,2}/.test(draft.text) && <small>{tr('tasks.ambiguousDateKeepingOriginalText')}</small>}
                {previous && (
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      setDraft(previous);
                      undo(undefined);
                    }}
                  >
                    {tr('tasks.undoSuggestions')}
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
              {moreOptions ? tr('tasks.fewerOptions') : tr('tasks.moreOptions')}
            </button>
            {moreOptions && (
              <div className="task-form-options">
                <label className="task-form-field">
                  <span>{tr('tasks.dueDate')}</span>
                  <input
                    type="date"
                    value={draft.dueDate ?? ''}
                    readOnly={saving || busy}
                    onChange={(event) => setDraft((old) => ({ ...old, dueDate: event.target.value || null }))}
                  />
                </label>
                <label className="task-form-field">
                  <span>{tr('tasks.repeatFrequency')}</span>
                  <select
                    aria-label={tr('tasks.repeatFrequency')}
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
                    <option value="">{tr('tasks.never')}</option>
                    {Object.entries(repeatLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {uiLabel(label)}
                      </option>
                    ))}
                  </select>
                  {form.kind === 'edit' && form.task.recurrence?.generated && (
                    <span>{tr('tasks.adjustTheRecurrenceOnTheNextTask')}</span>
                  )}
                </label>
                <label className="task-form-field">
                  <span>{tr('tasks.priority')}</span>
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
                    <option value="">{tr('database.unset')}</option>
                    {Object.entries(priorityLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {uiLabel(label)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="task-form-field">
                  <span>{tr('tasks.project')}</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={draft.project ?? ''}
                    readOnly={saving || busy}
                    placeholder={tr('tasks.enterAProjectTag')}
                    onChange={(event) => setDraft((old) => ({ ...old, project: event.target.value || null }))}
                  />
                </label>
              </div>
            )}
            <p className="task-dialog-note">
              {form.kind === 'edit' && !form.task.inbox
                ? tr('interfaceText.noteTaskLocation', { path: form.task.path, line: form.task.line })
                : tr('tasks.savedToTheMarkdownInboxSyncFollows')}
            </p>
            {notice && (
              <p className="task-dialog-error" role="alert">
                {uiMessage(notice)}
              </p>
            )}
            {!notice && !saving && form.kind === 'new' && form.continued && (
              <p className="task-dialog-note" role="status">
                {tr('tasks.savedAddAnotherTask')}
              </p>
            )}
            <footer className="task-dialog-footer">
              <button className="button" type="button" disabled={saving || busy} onClick={closeForm}>
                {tr('common.cancel')}
              </button>
              {form.kind === 'new' && (
                <button
                  className="button"
                  type="button"
                  disabled={saving || busy}
                  onClick={() => void saveForm(true)}
                >
                  {tr('tasks.saveAndContinue')}
                </button>
              )}
              <button className="button task-create" type="submit" disabled={saving || busy}>
                {saving ? tr('settings.saving') : tr('tasks.saveTask')}
              </button>
            </footer>
          </form>
        </div>
      )}
    </>
  );
}
