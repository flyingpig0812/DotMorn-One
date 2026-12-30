import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  X,
  FilePlus2,
  FolderPlus,
  LayoutGrid,
  TableProperties,
  ListFilter,
  ChevronsDownUp,
  ChevronsUpDown,
  LocateFixed,
} from 'lucide-react';
import type { Entry } from '../../../shared/contracts.ts';
import { readLocal, writeLocal, useLocal } from '../../lib/local.ts';
import { AttachmentMenu } from './TreeAttachments.tsx';
import { Popup } from '../../ui/Popup.tsx';
import { under } from '../../../shared/file-management.ts';

export type CreateKind = 'new' | 'folder' | 'base' | 'canvas';
export type BeginFile = (kind: CreateKind, parent: string) => void;
const kinds = [
  ['new', '新建笔记', FilePlus2],
  ['folder', '新建文件夹', FolderPlus],
  ['base', '新建数据库', TableProperties],
  ['canvas', '新建白板', LayoutGrid],
] as const;

export function NewEntry({
  kind,
  parent,
  name,
  change,
  templates,
  template,
  select,
  error,
  busy,
  cancel,
  submit,
}: {
  kind: CreateKind;
  parent: string;
  name: string;
  change: (name: string) => void;
  templates: string[];
  template: string;
  select: (name: string) => void;
  error: string;
  busy: boolean;
  cancel: () => void;
  submit: () => void;
}) {
  const [, caption, Icon] = kinds.find(([k]) => k === kind)!;
  const title = uiLabel(caption);
  const names = { new: 'common.noteName', folder: 'files.folderName', canvas: 'files.canvasName', base: 'files.baseName' } as const;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.scrollIntoView({ block: 'nearest' });
  }, [parent, kind]);
  return (
    <form
      className="new-entry"
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && name.trim()) submit();
      }}
      onKeyDown={(e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape' && !busy) cancel();
      }}
    >
      <div>
        <Icon size={15} />
        <input
          ref={input}
          maxLength={120}
          value={name}
          disabled={busy}
          placeholder={title}
          aria-label={tr(names[kind])}
          onChange={(e) => change(e.target.value)}
        />
        <button className="icon-button" aria-label={tr('common.create')} disabled={!name.trim() || busy}>
          <Check size={15} />
        </button>
        <button className="icon-button" type="button" aria-label={tr('common.cancel')} disabled={busy} onClick={cancel}>
          <X size={15} />
        </button>
      </div>
      {kind === 'new' && !!templates.length && (
        <select aria-label={tr('common.noteTemplate')} value={template} onChange={(e) => select(e.target.value)}>
          <option value="">{tr('common.blankNote')}</option>
          {templates.map((t) => (
            <option key={t} value={t}>
              {t.slice(10)}
            </option>
          ))}
        </select>
      )}
      {error && <p role="alert">{uiMessage(error)}</p>}
    </form>
  );
}

export function visibleFiles(items: Entry[]): Entry[] {
  const result: Entry[] = [];
  for (const item of items) {
    if (item.managed) continue;
    if (!item.children) {
      result.push(item);
      continue;
    }
    const children = visibleFiles(item.children);
    if (children.length || !item.children.length) result.push({ ...item, children });
  }
  return result;
}
export const treeSorts = ['名称升序', '名称降序', '创建时间较新', '创建时间较早', '修改时间较新', '修改时间较早'];
export function treeFolders(items: Entry[]): string[] {
  return items.flatMap((i) => (i.children ? [i.path, ...treeFolders(i.children)] : []));
}
export function foldTree(root: string, paths: string[], parent: string, closed: boolean) {
  const key = 'tree-fold:' + root;
  const subset = paths.filter((p) => !parent || under(p, parent));
  const previous = readLocal<string[]>(key, []);
  writeLocal(key, closed ? [...new Set([...previous, ...subset])] : previous.filter((p) => !subset.includes(p)));
}
export function TreeOptions({
  root,
  entries,
  begin,
  point,
  close,
}: {
  root: string;
  entries: Entry[];
  begin: BeginFile;
  point?: { x: number; y: number };
  close?: () => void;
}) {
  const [sort, setSort] = useLocal('sort:' + root, 0);
  const [own, show] = useState<{ x: number; y: number } | null>(null);
  const at = point ?? own;
  return (
    <>
      {!point && (
        <button
          className="icon-button"
          title={tr('files.fileExplorerOptions')}
          aria-label={tr('files.fileExplorerOptions')}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            show({ x: r.left, y: r.bottom });
          }}
        >
          <ListFilter size={16} />
        </button>
      )}
      {at && (
        <Popup
          {...at}
          title={tr('files.fileExplorerOptions')}
          dismiss={() => {
            show(null);
            close?.();
          }}
        >
          {kinds.map(([kind, label, Icon]) => (
            <button key={kind} role="menuitem" onClick={() => begin(kind, '')}>
              <Icon />
              {uiLabel(label)}
            </button>
          ))}
          <hr />
          <button role="menuitem" onClick={() => window.dispatchEvent(new Event('reveal-note'))}>
            <LocateFixed />
            {tr('files.revealCurrentNote')}
          </button>
          <button role="menuitem" onClick={() => foldTree(root, treeFolders(entries), '', false)}>
            <ChevronsUpDown />
            {tr('files.expandAll')}
          </button>
          <button role="menuitem" onClick={() => foldTree(root, treeFolders(entries), '', true)}>
            <ChevronsDownUp />
            {tr('files.collapseAll')}
          </button>
          <hr />
          <AttachmentMenu root={root} />
          <hr />
          {treeSorts.map((label, i) => (
            <button role="menuitemradio" aria-checked={sort === i} key={i} onClick={() => setSort(i)}>
              <Check style={{ visibility: sort === i ? 'visible' : 'hidden' }} />
              {uiLabel(label)}
            </button>
          ))}
        </Popup>
      )}
    </>
  );
}
