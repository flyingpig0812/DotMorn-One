import { boot } from '../../../platform/boot.ts';
import { useEffect, useRef, useState } from 'react';
import type { TaskDraft, TaskItem } from '../../../shared/contracts.ts';
import { quickFields } from '../../../shared/task-import.ts';
import { FormState, emptyDraft, type TaskCenterProps } from './taskModel.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';
import type { TaskFiltersModel } from './useTaskFilters.ts';

export function useTaskForm(
  props: TaskCenterProps,
  taskRecordsModel: TaskRecordsModel,
  taskFiltersModel: TaskFiltersModel,
) {
  const { quickAddRequested, onQuickAddHandled, initialTask, busy, edit, create } = props;
  const { undo, predict, setRecords, all, reloadRecords } = taskRecordsModel;
  const { canReorder } = taskFiltersModel;
  const [form, setForm] = useState<FormState | null>(null);
  const [draft, setDraft] = useState<TaskDraft>(emptyDraft);
  const [moreOptions, setMoreOptions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const textInput = useRef<HTMLInputElement>(null);
  const [awaitingFocus, setAwaitingFocus] = useState(false);

  useEffect(() => {
    if (!quickAddRequested) return;
    if (form || saving) {
      onQuickAddHandled?.();
      return;
    }
    setDraft({ ...emptyDraft, text: initialTask ?? '' });
    undo(undefined);
    setMoreOptions(false);
    setNotice(initialTask ? '来自笔记选区，确认后将独立写入收件箱。' : '');
    setForm({ kind: 'new' });
    onQuickAddHandled?.();
  }, [quickAddRequested, onQuickAddHandled]);

  useEffect(() => {
    if (!form) {
      setAwaitingFocus(false);
      return;
    }
    const input = textInput.current;
    // A Wayland compositor can keep another application in the foreground.
    // Prepare the input without waiting for background animation frames.
    if (boot?.os === 'linux' && !document.hasFocus()) {
      setAwaitingFocus(true);
      input?.focus();
      const resume = () => {
        setAwaitingFocus(false);
        if (document.activeElement === document.body) input?.focus();
      };
      window.addEventListener('focus', resume, { once: true });
      return () => window.removeEventListener('focus', resume);
    }
    setAwaitingFocus(false);
    const frame = requestAnimationFrame(() => input?.focus());
    return () => cancelAnimationFrame(frame);
  }, [form]);
  const quick = quickFields(draft);
  useEffect(() => {
    if (!form) undo(undefined);
  }, [form]);

  function startCreate() {
    setDraft(emptyDraft);
    setMoreOptions(false);
    setNotice('');
    setForm({ kind: 'new' });
  }

  function startEdit(task: TaskItem) {
    setDraft({
      text: task.text,
      dueDate: task.dueDate,
      priority: task.priority,
      project: task.project,
      repeat: task.recurrence?.frequency ?? null,
    });
    setMoreOptions(true);
    setNotice('');
    setForm({ kind: 'edit', task });
  }

  async function saveForm(keepOpen = false) {
    if (!form || saving || busy) return;
    if (!draft.text.trim()) {
      setNotice('请填写任务内容。');
      textInput.current?.focus();
      return;
    }
    if (draft.repeat && !draft.dueDate) {
      setMoreOptions(true);
      setNotice('设置重复时需要填写截止日期。');
      return;
    }
    const continueCreating = keepOpen && form.kind === 'new';
    setSaving(true);
    setNotice('');
    if (form.kind === 'new' && !continueCreating) {
      setForm(null);
      setNotice('正在保存「' + draft.text + '」…');
    }
    try {
      if (form.kind === 'edit')
        predict(form.task, {
          text: draft.text,
          dueDate: draft.dueDate,
          priority: draft.priority,
          project: draft.project,
        });
      const ok = form.kind === 'edit' ? await edit(form.task, draft) : await create(draft);
      if (!ok) {
        setForm(form);
        setRecords(all);
        setNotice('任务或来源笔记已变化，请刷新后重试。');
        await reloadRecords();
        return;
      }
      if (!continueCreating) setForm(null);
      if (form.kind === 'new' && !continueCreating) setNotice(canReorder ? '' : '已保存到任务收件箱。');
      await reloadRecords();
      if (continueCreating) {
        setDraft(emptyDraft);
        setForm({ kind: 'new', continued: true });
      }
    } finally {
      setSaving(false);
    }
  }

  function closeForm() {
    if (!saving && !busy) {
      setForm(null);
      setNotice('');
    }
  }
  return {
    setNotice,
    saving,
    setSaving,
    startCreate,
    notice,
    startEdit,
    setDraft,
    setMoreOptions,
    form,
    closeForm,
    saveForm,
    draft,
    awaitingFocus,
    textInput,
    quick,
    moreOptions,
  };
}
export type TaskFormModel = ReturnType<typeof useTaskForm>;
