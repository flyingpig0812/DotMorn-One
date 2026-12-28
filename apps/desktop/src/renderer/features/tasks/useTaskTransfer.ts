import { serializeTasks } from './task-export.ts';
import { downloadBlob } from '../../lib/download.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useState } from 'react';
import type { TaskImportEntry } from '../../../shared/contracts.ts';
import { parseTasks } from '../../../shared/task-import.ts';
import { type TaskCenterProps } from './taskModel.ts';
import type { TaskFiltersModel } from './useTaskFilters.ts';
import type { TaskFormModel } from './useTaskForm.ts';
import type { TaskRecordsModel } from './useTaskRecords.ts';

export function useTaskTransfer(
  taskFiltersModel: TaskFiltersModel,
  taskFormModel: TaskFormModel,
  taskRecordsModel: TaskRecordsModel,
  props: TaskCenterProps,
) {
  const { results, today, inboxTasks } = taskFiltersModel;
  const { setNotice, saving, setSaving } = taskFormModel;
  const { review, reloadRecords } = taskRecordsModel;
  const { busy, root, onImported } = props;
  const [ioOpen, setIoOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<TaskImportEntry[] | null>(null);

  function exportTasks(format: 'markdown' | 'csv' | 'json') {
    const { text, mime, ext } = serializeTasks(results, format);
    downloadBlob(new Blob([text], { type: mime }), `mynode-tasks-${today}.${ext}`);
    setNotice(`已导出 ${results.length} 条任务（${ext.toUpperCase()}）。`);
  }

  function previewImport() {
    try {
      const result = parseTasks(
        importText,
        inboxTasks.map((t) => t.text),
      );
      review(result);
      setImportPreview(result.errors.length ? null : result.entries);
      setNotice('');
    } catch {
      review(undefined);
      setImportPreview(null);
      setNotice('导入内容格式无法解析，请检查 JSON / CSV / Markdown。');
    }
  }

  async function confirmImport() {
    if (!importPreview?.length || saving || busy) return;
    setSaving(true);
    try {
      const result = await hostPlatform.tasks.importInboxTasks(root, importPreview);
      if (!result.ok) {
        setNotice('收件箱在导入期间发生变化，请重试。');
      } else {
        setNotice(
          `已导入 ${result.added} 条任务到收件箱${result.skipped ? `（跳过 ${result.skipped} 条无效项）` : ''}。`,
        );
        setImportText('');
        review(undefined);
        setImportPreview(null);
        setIoOpen(false);
        await onImported?.();
        await reloadRecords();
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '导入任务失败。');
    } finally {
      setSaving(false);
    }
  }
  return {
    setIoOpen,
    ioOpen,
    exportTasks,
    importText,
    setImportText,
    setImportPreview,
    previewImport,
    importPreview,
    confirmImport,
  };
}
export type TaskTransferModel = ReturnType<typeof useTaskTransfer>;
