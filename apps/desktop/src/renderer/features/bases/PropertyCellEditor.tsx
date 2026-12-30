import { tr, uiLabel } from '../../../i18n/index.ts';
import { cellText } from './baseDisplay.ts';
import { errorMessage } from '../../../shared/errors.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useState } from 'react';
import type { NotePropertyChange, NotePropertyValue } from '../../../shared/contracts.ts';

type PropertyKind = 'text' | 'number' | 'boolean' | 'list';
type CellEdit = {
  path: string;
  field: string;
  column?: number;
  revision: string;
  kind: PropertyKind;
  input: string;
  canChooseKind: boolean;
  conflict: boolean;
};

export type SaveNoteProperty = (change: Omit<NotePropertyChange, 'root'>) => Promise<boolean | null>;

const kindLabels: Record<PropertyKind, string> = {
  text: '文本',
  number: '数字',
  boolean: '布尔值',
  list: '文本列表',
};

function kindOf(value: NotePropertyValue | null): PropertyKind {
  if (Array.isArray(value)) return 'list';
  if (typeof value === 'boolean') return 'boolean';
  return typeof value === 'number' ? 'number' : 'text';
}

function readDraft(edit: CellEdit): NotePropertyValue {
  if (edit.kind === 'list') return edit.input.split(/\r?\n/u).filter(Boolean);
  if (edit.kind === 'boolean') return edit.input === 'true';
  if (edit.kind === 'number') {
    const text = edit.input.trim();
    const value = Number(text);
    if (
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(text) ||
      !Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value))
    ) {
      throw new Error('请输入支持范围内的数字。');
    }
    return value;
  }
  return edit.input;
}

export function propertyErrorMessage(error: unknown) {
  return errorMessage(error, '该操作无法完成。');
}

export function usePropertyCellEditor(root: string, busy: boolean, save: SaveNoteProperty) {
  const [edit, setEdit] = useState<CellEdit | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const locked = busy || pending;

  async function beginEdit(path: string, field: string, column?: number) {
    if (locked || edit) return;
    setPending(true);
    setNotice('');
    try {
      const { revision, value } = await hostPlatform.knowledge.readNoteProperty(root, path, field);
      setEdit({
        path,
        field,
        column,
        revision,
        kind: kindOf(value),
        input: Array.isArray(value) ? value.join('\n') : String(value ?? ''),
        canChooseKind: value === null,
        conflict: false,
      });
    } catch (error) {
      setNotice(propertyErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  function cancelEdit() {
    if (locked) return;
    setEdit(null);
    setNotice('');
  }

  function changeInput(input: string) {
    setEdit((current) => current && { ...current, input });
  }

  function changeKind(kind: PropertyKind) {
    setEdit((current) => current && { ...current, kind, input: kind === 'boolean' ? 'false' : '' });
  }

  async function saveEdit() {
    if (!edit || edit.conflict || locked) return;
    setPending(true);
    setNotice('');
    try {
      const value = readDraft(edit);
      const result = await save({ path: edit.path, field: edit.field, revision: edit.revision, value });
      if (result === false) {
        setEdit({ ...edit, conflict: true });
        setNotice('笔记已在外部修改或移动。输入已保留，请重新读取最新属性再保存。');
      } else if (result === true) {
        setEdit(null);
        setNotice('属性已保存。');
      }
    } catch (error) {
      setNotice(propertyErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function refreshEdit() {
    if (!edit || !edit.conflict || locked) return;
    setPending(true);
    try {
      const latest = await hostPlatform.knowledge.readNoteProperty(root, edit.path, edit.field);
      if (latest.value !== null && kindOf(latest.value) !== edit.kind) {
        setNotice('最新属性类型已变更。输入仍保留，可复制后取消编辑，再打开该单元格。');
        return;
      }
      const display = cellText(latest.value, tr('database.unset'));
      setEdit({ ...edit, revision: latest.revision, canChooseKind: latest.value === null, conflict: false });
      setNotice(tr('service.propertyRefresh', { v0: display }));
    } catch (error) {
      setNotice(propertyErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return {
    edit,
    pending,
    locked,
    notice,
    setNotice,
    beginEdit,
    cancelEdit,
    changeInput,
    changeKind,
    saveEdit,
    refreshEdit,
  };
}

export type PropertyCellController = ReturnType<typeof usePropertyCellEditor>;

export function PropertyCell({
  editor,
  path,
  field,
  column,
  label,
  display,
}: {
  editor: PropertyCellController;
  path: string;
  field: string;
  column?: number;
  label: string;
  display: string;
}) {
  const { edit, locked, beginEdit, cancelEdit, changeInput, changeKind, saveEdit, refreshEdit } = editor;
  if (edit?.path !== path || edit.field !== field || edit.column !== column) {
    return (
      <button
        type="button"
        className="property-cell-value"
        disabled={locked || !!edit}
        title={tr('database.doubleClickOrPressEnterToEdit') + ' ' + label}
        aria-label={display ? undefined : tr('database.fillIn') + ' ' + label}
        onClick={(event) => {
          if (event.detail === 0) void beginEdit(path, field, column);
        }}
        onDoubleClick={() => void beginEdit(path, field, column)}
      >
        {display || '—'}
      </button>
    );
  }
  return (
    <form
      className="property-cell-edit"
      aria-label={tr('database.editProperty') + ' ' + label}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancelEdit();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void saveEdit();
      }}
    >
      {edit.canChooseKind && (
        <select
          aria-label={tr('database.propertyType')}
          disabled={locked || edit.conflict}
          value={edit.kind}
          onChange={(event) => changeKind(event.target.value as PropertyKind)}
        >
          {Object.entries(kindLabels).map(([kind, title]) => (
            <option key={kind} value={kind}>
              {uiLabel(title)}
            </option>
          ))}
        </select>
      )}
      {edit.kind === 'list' ? (
        <textarea
          aria-label={tr('database.value')}
          placeholder={tr('database.oneItemPerLine')}
          autoFocus
          disabled={locked}
          rows={3}
          value={edit.input}
          onChange={(event) => changeInput(event.target.value)}
        />
      ) : edit.kind === 'boolean' ? (
        <select
          aria-label={tr('database.value')}
          autoFocus
          disabled={locked}
          value={edit.input}
          onChange={(event) => changeInput(event.target.value)}
        >
          <option value="true">{tr('database.yes')}</option>
          <option value="false">{tr('database.no')}</option>
        </select>
      ) : (
        <input
          aria-label={tr('database.value')}
          autoFocus
          disabled={locked}
          maxLength={4096}
          inputMode={edit.kind === 'number' ? 'decimal' : 'text'}
          value={edit.input}
          onChange={(event) => changeInput(event.target.value)}
        />
      )}
      <div className="property-edit-actions">
        {edit.conflict && (
          <button type="button" className="button" disabled={locked} onClick={() => void refreshEdit()}>
            {tr('database.reloadProperties')}
          </button>
        )}
        <button type="submit" className="button" disabled={locked || edit.conflict}>
          {tr('database.saveProperties')}
        </button>
        <button type="button" className="button" disabled={locked} onClick={cancelEdit}>
          {tr('database.cancelEditing')}
        </button>
      </div>
    </form>
  );
}
