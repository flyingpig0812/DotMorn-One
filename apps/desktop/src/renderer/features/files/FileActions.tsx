import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FileText, Folder, LayoutDashboard, Paperclip, TableProperties, Trash2, Undo2, X } from 'lucide-react';
import type { Entry } from '../../../shared/contracts.ts';
import type { MovePreview, TrashItem } from '../../../shared/file-management.ts';

export type FileMenuAction = {
  kind: 'menu';
  entry: Entry;
  x: number;
  y: number;
  trigger: HTMLElement;
  confirmDelete?: boolean;
};

export type FileAction = FileMenuAction | { kind: 'rename'; entry: Entry } | FileDialog;

type FileDialog =
  | { kind: 'folder'; parent: string }
  | { kind: 'preview'; preview: MovePreview }
  | { kind: 'trash'; root: string; items: TrashItem[]; confirmId?: string }
  | { kind: 'restore'; item: TrashItem };

type Props = {
  action: FileDialog;
  busy: boolean;
  error: string;
  close: () => void;
  choose: (action: FileAction) => void;
  createFolder: (parent: string, name: string) => void;
  move: (preview: MovePreview) => void;
  restore: (id: string, other?: string) => void;
  purge: (item: TrashItem) => void;
};

const titles = {
  folder: '新建文件夹',
  preview: '检查引用更新',
  trash: '回收站',
  restore: '恢复文件',
};

// 同一路径的记录可能在一秒内多次入站，只在时间无法区分时补充精度。
function trashTimes(items: TrashItem[]) {
  const labels = items.map((item) => new Date(item.deletedAt).toLocaleString(displayLocale()));
  const groups = new Map<string, number[]>();
  items.forEach((item, index) => {
    const key = item.path + '\0' + labels[index];
    const group = groups.get(key);
    if (group) group.push(index);
    else groups.set(key, [index]);
  });
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const exact = new Set(group.map((index) => items[index].deletedAt));
    group.forEach((index, i) => {
      labels[index] += '.' + String(new Date(items[index].deletedAt).getMilliseconds()).padStart(3, '0');
      if (exact.size < group.length) labels[index] += ' · ' + (i + 1) + '/' + group.length;
    });
  }
  return labels;
}

function trashType(item: TrashItem) {
  if (item.folder) return { Icon: Folder, label: '文件夹' };
  if (/\.md$/i.test(item.path)) return { Icon: FileText, label: '笔记' };
  if (/\.base$/i.test(item.path)) return { Icon: TableProperties, label: '数据库' };
  if (/\.canvas$/i.test(item.path)) return { Icon: LayoutDashboard, label: '白板' };
  return { Icon: Paperclip, label: '附件' };
}

export function FileActions({ action, busy, error, close, choose, createFolder, move, restore, purge }: Props) {
  const [value, setValue] = useState('');

  const items = action.kind === 'trash' ? action.items : undefined;
  const times = useMemo(() => (items ? trashTimes(items) : []), [items]);
  const trashList = useRef<HTMLUListElement>(null);
  const beforeConfirm = useRef<{ scroll: number; index: number } | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (action.kind !== 'trash' || busy) return;
    const list = trashList.current;
    if (action.confirmId) {
      const cancel = list?.querySelector<HTMLButtonElement>('.trash-cancel');
      cancel?.focus({ preventScroll: true });
      cancel?.closest('li')?.scrollIntoView({ block: 'nearest' });
    } else if (beforeConfirm.current) {
      const { scroll, index } = beforeConfirm.current;
      beforeConfirm.current = null;
      if (list) list.scrollTop = scroll;
      const row = list?.children[Math.min(index, list.children.length - 1)];
      (row?.querySelector<HTMLButtonElement>('.trash-delete') ?? closeButton.current)?.focus({
        preventScroll: true,
      });
    }
  }, [action, busy]);

  function cancelDelete() {
    if (action.kind === 'trash' && !busy) choose({ ...action, confirmId: undefined });
  }

  function submit() {
    if (busy) return;
    switch (action.kind) {
      case 'folder':
        if (value.trim()) createFolder(action.parent, value);
        break;
      case 'preview':
        move(action.preview);
        break;
      case 'restore':
        restore(action.item.id, value || undefined);
        break;
    }
  }

  const submitLabel = action.kind === 'preview' ? '确认并更新引用' : action.kind === 'restore' ? '恢复' : '创建';

  return (
    <div className="modal-layer">
      <form
        className="modal file-action-modal"
        aria-modal="true"
        role="dialog"
        aria-labelledby="file-action-title"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (busy) return;
            if (action.kind === 'trash' && action.confirmId) cancelDelete();
            else close();
          }
        }}
      >
        <div className="file-action-heading">
          <h2 id="file-action-title">{uiLabel(titles[action.kind])}</h2>
          <button
            type="button"
            ref={closeButton}
            className="icon-button"
            aria-label={tr('files.closeFileActions')}
            onClick={close}
            disabled={busy}
            autoFocus={action.kind === 'trash' || action.kind === 'preview'}
          >
            <X size={16} />
          </button>
        </div>
        {action.kind === 'folder' && (
          <>
            <p className="file-action-path">{action.parent || tr('files.vaultRoot')}</p>
            <label htmlFor="file-action-name">{tr('files.name')}</label>
            <input
              id="file-action-name"
              autoFocus
              value={value}
              disabled={busy}
              maxLength={120}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setValue(event.target.value)}
            />
          </>
        )}
        {action.kind === 'preview' && (
          <>
            <p className="file-action-path">
              {action.preview.from} → {action.preview.to}
            </p>
            <div className="file-action-scroll">
              <h3>{action.preview.changes.length ? tr('files.filesToUpdate') : tr('files.noLinksNeedUpdating')}</h3>
              <ul>
                {action.preview.changes.map(({ path, count }) => (
                  <li key={path}>
                    {path} · {count} {tr('editor.matches')}
                  </li>
                ))}
              </ul>
              {!!action.preview.warnings.length && (
                <>
                  <h3>{tr('files.linksRequiringReview')}</h3>
                  <ul>
                    {action.preview.warnings.map(({ path, line, message }, i) => (
                      <li key={i}>
                        {path}
                        {line ? ' ' + tr('common.line') + ' ' + line + ' ' + tr('common.line2') : ''} · {uiMessage(message)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </>
        )}
        {action.kind === 'trash' &&
          (action.items.length ? (
            <ul ref={trashList} className="file-action-scroll trash-list" aria-busy={busy}>
              {action.items.map((item, index) => {
                const { Icon, label } = trashType(item);
                const confirming = action.confirmId === item.id;
                return (
                  <li key={item.id} className={confirming ? 'confirming' : undefined}>
                    <div className="trash-info">
                      <Icon size={17} role="img" aria-label={uiLabel(label)} />
                      <div>
                        <strong>{item.path}</strong>
                        <small>{times[index]}</small>
                      </div>
                    </div>
                    {confirming ? (
                      <>
                        <p id="trash-warning" role="alert">
                          {item.folder
                            ? tr('files.permanentlyDeleteThisFolderAndEverythingInside')
                            : tr('files.permanentlyDeleteThisFileYouCannotRestore')}
                        </p>
                        <div className="trash-actions">
                          <button
                            type="button"
                            className="button trash-cancel"
                            disabled={busy}
                            onClick={cancelDelete}
                          >
                            {tr('common.cancel')}
                          </button>
                          <button
                            type="button"
                            className="button trash-confirm"
                            disabled={busy}
                            aria-describedby="trash-warning"
                            onClick={(event) => {
                              if (event.detail <= 1) purge(item);
                            }}
                          >
                            <Trash2 size={15} />
                            {busy ? tr('files.deleting') : tr('files.confirmPermanentDeletion')}
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="trash-actions">
                        <button
                          type="button"
                          className="button"
                          disabled={busy || !!action.confirmId}
                          onClick={() => choose({ kind: 'restore', item })}
                        >
                          <Undo2 size={15} />
                          {tr('files.restore')}
                        </button>
                        <button
                          type="button"
                          className="button trash-delete"
                          disabled={busy || !!action.confirmId}
                          onClick={() => {
                            beforeConfirm.current = { scroll: trashList.current?.scrollTop ?? 0, index };
                            choose({ ...action, confirmId: item.id });
                          }}
                        >
                          <Trash2 size={15} />
                          {tr('files.deletePermanently')}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>{tr('files.trashIsEmpty')}</p>
          ))}
        {action.kind === 'restore' && (
          <>
            <p className="file-action-path">{action.item.path}</p>
            <label htmlFor="restore-path">{tr('files.alternatePathOptional')}</label>
            <input
              id="restore-path"
              autoFocus
              value={value}
              disabled={busy}
              placeholder={tr('files.leaveBlankToRestoreTheOriginalPath')}
              onChange={(event) => setValue(event.target.value)}
            />
            <p className="file-action-hint">{tr('files.ifTheOriginalPathIsInUse')}</p>
          </>
        )}
        {error && (
          <p className="modal-error" role="alert">
            {uiMessage(error)}
          </p>
        )}
        {action.kind !== 'trash' && (
          <div className="modal-actions">
            <button type="button" className="button" onClick={close} disabled={busy}>
              {tr('common.cancel')}
            </button>
            <button
              type="submit"
              className="button primary"
              disabled={busy || (action.kind === 'folder' && !value.trim())}
            >
              {uiLabel(submitLabel)}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
