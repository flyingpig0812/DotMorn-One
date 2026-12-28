import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  PencilLine,
  Plus,
  RefreshCw,
  Settings2,
  TableProperties,
  Trash2,
} from 'lucide-react';
import type { BaseResult, BaseViewAction } from '../../../shared/bases.ts';
import type { IndexState, NotePropertyValue } from '../../../shared/contracts.ts';
import { BaseCards } from './BaseCards.tsx';
import { BaseTable } from './BaseTable.tsx';
import { BaseViewEditor } from './BaseViewEditor.tsx';
import { usePropertyCellEditor, type SaveNoteProperty } from './PropertyCellEditor.tsx';

const pageSize = 150;
const maxBatchRows = 200;

type BatchKind = 'string' | 'number' | 'boolean' | 'list';

export function BaseView({
  root,
  path,
  index,
  busy,
  open,
  save,
  onBatchSaved,
}: {
  root: string;
  path: string;
  index: IndexState | null;
  busy: boolean;
  open: (path: string) => Promise<void>;
  save: SaveNoteProperty;
  onBatchSaved?: () => Promise<void>;
}) {
  const [view, setView] = useState(0);
  const [reload, setReload] = useState(0);
  const [visible, setVisible] = useState(pageSize);
  const [editing, setEditing] = useState<number | null | undefined>(undefined);
  const [managing, setManaging] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [batchMode, setBatchMode] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchField, setBatchField] = useState('');
  const [batchKind, setBatchKind] = useState<BatchKind>('string');
  const [batchInput, setBatchInput] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchError, setBatchError] = useState('');
  const cellEditor = usePropertyCellEditor(root, busy || editing !== undefined || managing || batchBusy, save);
  const cellActive = cellEditor.pending || !!cellEditor.edit;
  const tableLocked = busy || cellActive || managing || batchBusy;
  const [settled, setSettled] = useState<{
    key: string;
    result?: BaseResult;
    error?: string;
  } | null>(null);
  const ready = index?.root === root && !index.indexing;
  const key = [index?.revision, view, reload].join(':');

  useEffect(() => {
    if (!ready || cellActive) return;
    let active = true;
    void hostPlatform.bases.readBaseView(root, path, view).then(
      (result) => {
        if (active) {
          setSettled({ key, result });
          setSelectedPaths((prev) => {
            if (!prev.size) return prev;
            const valid = new Set(result.rows.map((row) => row.path));
            const next = new Set([...prev].filter((item) => valid.has(item)));
            return next.size === prev.size ? prev : next;
          });
        }
      },
      (error: unknown) => {
        if (active) setSettled({ key, error: error instanceof Error ? error.message : '无法读取数据库文件。' });
      },
    );
    return () => {
      active = false;
    };
  }, [root, path, view, key, ready, cellActive]);

  // 编辑期间保留原表格，避免外部索引刷新移走正在编辑的行。
  const current = cellActive || (ready && settled?.key === key) ? settled : null;
  const result = current?.result;
  const error = current?.error || result?.error;
  const views = settled?.result?.views ?? [];
  const title = path
    .split('/')
    .at(-1)!
    .replace(/\.base$/iu, '');
  const currentViewType = result ? views[result.selected]?.type : undefined;
  const editableColumns = (result?.columns ?? []).filter(
    (col): col is typeof col & { field: string } => !!col.field && !col.formula,
  );

  async function runViewAction(action: BaseViewAction) {
    if (!result || tableLocked) return;
    if (action.kind === 'delete' && !window.confirm(`确定要删除视图「${views[action.view]?.name ?? ''}」吗？`))
      return;
    setManaging(true);
    setActionNotice('');
    try {
      const state = await hostPlatform.bases.readBaseEditor(root, path, action.view);
      const response = await hostPlatform.bases.manageBaseView({ root, path, revision: state.revision, action });
      if (!response.ok) {
        setActionNotice('数据库配置在外部发生了变化，已重新读取。');
      } else {
        setView(response.result.selected);
        setActionNotice(
          action.kind === 'duplicate'
            ? '已复制视图。'
            : action.kind === 'delete'
              ? '已删除视图。'
              : '已调整视图顺序。',
        );
      }
      setReload((old) => old + 1);
    } catch (reason) {
      setActionNotice(reason instanceof Error ? reason.message : '视图操作失败。');
    } finally {
      setManaging(false);
    }
  }

  function openBatchDialog() {
    if (!editableColumns.length) return;
    setBatchField(editableColumns[0].field);
    setBatchKind('string');
    setBatchInput('');
    setBatchError('');
    setBatchOpen(true);
  }

  async function submitBatchEdit() {
    if (!result || !batchField || batchBusy) return;
    const targets = result.rows.filter((row) => selectedPaths.has(row.path));
    if (!targets.length) return;
    if (targets.length > maxBatchRows) {
      setBatchError(`单次批量修改最多支持 ${maxBatchRows} 篇笔记。`);
      return;
    }
    let value: NotePropertyValue;
    if (batchKind === 'number') {
      const parsed = Number(batchInput);
      if (!batchInput.trim() || !Number.isFinite(parsed)) {
        setBatchError('请输入有效的数字。');
        return;
      }
      value = parsed;
    } else if (batchKind === 'boolean') {
      value = batchInput === 'true';
    } else if (batchKind === 'list') {
      value = batchInput
        .split(/[,，\n]/u)
        .map((item) => item.trim())
        .filter(Boolean);
    } else {
      value = batchInput;
    }

    setBatchBusy(true);
    setBatchError('');
    try {
      const colIndex = result.columns.findIndex((col) => col.field === batchField);
      const writable = targets.filter((row) => !row.readOnlyCells?.includes(colIndex));
      if (!writable.length) {
        setBatchError('所选笔记中该字段全部为只读，无法批量写入。');
        return;
      }
      const items: { path: string; revision: string }[] = [];
      const skipped: string[] = [];
      for (const row of writable) {
        try {
          const cell = await hostPlatform.knowledge.readNoteProperty(root, row.path, batchField);
          items.push({ path: row.path, revision: cell.revision });
        } catch {
          skipped.push(row.path);
        }
      }
      if (!items.length) {
        setBatchError('未能读取到可写入的目标笔记。');
        return;
      }
      const outcome = await hostPlatform.knowledge.batchSetNoteProperty({ root, field: batchField, value, items });
      const parts = [`已更新 ${outcome.updated.length} 篇`];
      if (outcome.conflicts.length) parts.push(`版本冲突跳过 ${outcome.conflicts.length} 篇`);
      const failCount = outcome.failed.length + skipped.length;
      if (failCount) parts.push(`失败/只读跳过 ${failCount} 篇`);
      setActionNotice(`批量修改「${batchField}」完成：${parts.join('，')}。`);
      setBatchOpen(false);
      setSelectedPaths(new Set());
      await onBatchSaved?.();
      setReload((old) => old + 1);
    } catch (reason) {
      setBatchError(reason instanceof Error ? reason.message : '批量修改失败。');
    } finally {
      setBatchBusy(false);
    }
  }

  return (
    <section className="properties-view base-view" aria-label="数据库预览">
      <header className="properties-header">
        <div>
          <TableProperties size={21} />
          <h1 title={path}>{title}</h1>
        </div>
        <span>{path}</span>
      </header>
      <div className="property-view-toolbar">
        {views.length > 0 && (
          <select
            aria-label="数据库视图"
            value={result?.selected ?? view}
            disabled={!current || tableLocked}
            onChange={(event) => {
              setView(Number(event.target.value));
              setVisible(pageSize);
              setSelectedPaths(new Set());
            }}
          >
            {views.map((item, position) => (
              <option key={position} value={position}>
                {item.name}
                {item.type === 'table' || item.type === 'cards' ? '' : '（暂不支持）'}
              </option>
            ))}
          </select>
        )}
        {result && (currentViewType === 'table' || currentViewType === 'cards') && (
          <>
            <button
              type="button"
              className="button"
              disabled={tableLocked}
              onClick={() => setEditing(result.selected)}
            >
              <Settings2 size={14} />
              配置视图
            </button>
            <button
              type="button"
              className="icon-button"
              title="复制当前视图"
              aria-label="复制当前视图"
              disabled={tableLocked || views.length >= 50}
              onClick={() => void runViewAction({ kind: 'duplicate', view: result.selected })}
            >
              <Copy size={14} />
            </button>
            <button
              type="button"
              className="icon-button"
              title="前移视图"
              aria-label="前移视图"
              disabled={tableLocked || result.selected === 0}
              onClick={() => void runViewAction({ kind: 'move', view: result.selected, direction: 'up' })}
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              className="icon-button"
              title="后移视图"
              aria-label="后移视图"
              disabled={tableLocked || result.selected >= views.length - 1}
              onClick={() => void runViewAction({ kind: 'move', view: result.selected, direction: 'down' })}
            >
              <ArrowDown size={14} />
            </button>
            <button
              type="button"
              className="icon-button"
              title="删除当前视图"
              aria-label="删除当前视图"
              disabled={tableLocked || views.length <= 1}
              onClick={() => void runViewAction({ kind: 'delete', view: result.selected })}
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
        {!!result?.views.length && (
          <button
            type="button"
            className="button"
            disabled={tableLocked || views.length >= 50}
            onClick={() => setEditing(null)}
          >
            <Plus size={14} />
            新增表格视图
          </button>
        )}
        {result?.viewType === 'table' && editableColumns.length > 0 && (
          <button
            type="button"
            className="button"
            disabled={tableLocked}
            aria-pressed={batchMode}
            onClick={() => {
              setBatchMode((old) => !old);
              setSelectedPaths(new Set());
            }}
          >
            <PencilLine size={14} />
            {batchMode ? '退出批量' : '批量编辑'}
          </button>
        )}
        <button
          type="button"
          className="button"
          onClick={() => setReload((old) => old + 1)}
          disabled={!current || tableLocked}
        >
          <RefreshCw size={14} />
          重新读取
        </button>
        {result && !error && (
          <span className="property-view-unsaved" role="status">
            {result.rows.length} 条笔记{result.groups ? ` · ${result.groups.length} 组` : ''}
          </span>
        )}
      </div>
      {batchMode && result?.viewType === 'table' && (
        <div className="base-batch-bar">
          <span>已选 {selectedPaths.size} 篇笔记</span>
          <button
            type="button"
            className="button primary"
            disabled={tableLocked || !selectedPaths.size || !editableColumns.length}
            onClick={openBatchDialog}
          >
            <PencilLine size={14} />
            批量修改属性
          </button>
          <button
            type="button"
            className="button"
            disabled={tableLocked}
            onClick={() => {
              setSelectedPaths(new Set());
              setBatchMode(false);
            }}
          >
            取消选择
          </button>
        </div>
      )}
      {actionNotice && (
        <p className="property-edit-notice" role="status">
          {actionNotice}
        </p>
      )}
      {cellEditor.notice && (
        <p className="property-edit-notice" role="status">
          {cellEditor.notice}
        </p>
      )}
      {!current && (
        <p className="base-notice" role="status">
          {ready ? '正在读取表格…' : '正在索引笔记…'}
        </p>
      )}
      {error && (
        <p className="banner error base-notice" role="alert">
          {error}
        </p>
      )}
      {result && !error && !!index?.skipped && (
        <p className="base-notice base-warnings">有 {index.skipped} 篇笔记暂未编入索引。</p>
      )}
      {result?.warnings.length ? (
        <ul className="base-notice base-warnings">
          {result.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      {result &&
        !error &&
        (result.rows.length ? (
          <div className="properties-scroll base-scroll">
            {result.viewType === 'cards' ? (
              <BaseCards result={result} visible={visible} busy={tableLocked} open={open} />
            ) : (
              <BaseTable
                result={result}
                visible={visible}
                busy={tableLocked}
                open={open}
                editor={cellEditor}
                selectedPaths={batchMode && editableColumns.length ? selectedPaths : undefined}
                onToggleRow={(rowPath) =>
                  setSelectedPaths((prev) => {
                    const next = new Set(prev);
                    if (next.has(rowPath)) next.delete(rowPath);
                    else next.add(rowPath);
                    return next;
                  })
                }
                onToggleAll={(paths, checked) =>
                  setSelectedPaths((prev) => {
                    const next = new Set(prev);
                    for (const item of paths) {
                      if (checked) next.add(item);
                      else next.delete(item);
                    }
                    return next;
                  })
                }
              />
            )}
            {visible < result.rows.length && (
              <button
                type="button"
                className="button base-more"
                onClick={() => setVisible((old) => old + pageSize)}
              >
                加载更多
              </button>
            )}
          </div>
        ) : (
          <p className="base-notice">没有符合条件的笔记。</p>
        ))}

      {batchOpen && result && (
        <dialog open className="modal file-action-modal" aria-modal="true" aria-label="批量修改属性">
          <h3>批量修改属性（已选 {selectedPaths.size} 篇）</h3>
          <div className="base-editor-content">
            <div className="base-editor-row">
              <label htmlFor="batch-field">目标字段</label>
              <select id="batch-field" value={batchField} onChange={(event) => setBatchField(event.target.value)}>
                {editableColumns.map((col) => (
                  <option key={col.field} value={col.field}>
                    {col.label} ({col.field})
                  </option>
                ))}
              </select>
            </div>
            <div className="base-editor-row">
              <label htmlFor="batch-kind">值类型</label>
              <select
                id="batch-kind"
                value={batchKind}
                onChange={(event) => {
                  const next = event.target.value as BatchKind;
                  setBatchKind(next);
                  setBatchInput(next === 'boolean' ? 'true' : '');
                }}
              >
                <option value="string">文本</option>
                <option value="number">数字</option>
                <option value="boolean">是／否</option>
                <option value="list">文本列表（逗号或换行分隔）</option>
              </select>
            </div>
            <div className="base-editor-row">
              <label htmlFor="batch-value">新值</label>
              {batchKind === 'boolean' ? (
                <select
                  id="batch-value"
                  value={batchInput}
                  onChange={(event) => setBatchInput(event.target.value)}
                >
                  <option value="true">是</option>
                  <option value="false">否</option>
                </select>
              ) : batchKind === 'list' ? (
                <textarea
                  id="batch-value"
                  rows={3}
                  value={batchInput}
                  onChange={(event) => setBatchInput(event.target.value)}
                />
              ) : (
                <input
                  id="batch-value"
                  type={batchKind === 'number' ? 'number' : 'text'}
                  step="any"
                  value={batchInput}
                  onChange={(event) => setBatchInput(event.target.value)}
                />
              )}
            </div>
            <div className="file-action-scroll">
              <h4>受影响笔记</h4>
              <ul>
                {[...selectedPaths].slice(0, 30).map((item) => (
                  <li key={item}>{item}</li>
                ))}
                {selectedPaths.size > 30 && <li>…及其他 {selectedPaths.size - 30} 篇</li>}
              </ul>
            </div>
            {batchError && (
              <p role="alert" className="modal-error">
                {batchError}
              </p>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="button" disabled={batchBusy} onClick={() => setBatchOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="button primary"
              disabled={batchBusy}
              onClick={() => void submitBatchEdit()}
            >
              确认写入
            </button>
          </div>
        </dialog>
      )}

      {editing !== undefined && (
        <BaseViewEditor
          root={root}
          path={path}
          view={editing}
          close={(reloadConfig) => {
            setEditing(undefined);
            if (reloadConfig) setReload((old) => old + 1);
          }}
          finish={(selected) => {
            setEditing(undefined);
            setView(selected);
            setVisible(pageSize);
            setReload((old) => old + 1);
          }}
        />
      )}
    </section>
  );
}
