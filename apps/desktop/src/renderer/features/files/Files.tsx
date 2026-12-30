import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { treeRows, topLevelPicks } from '../../../shared/tree-window.ts';
import { useTreeWindow } from './useTreeWindow.ts';
import { filterTreeAttachments } from '../../../shared/tree-attachments.ts';
import { useTreeAttachments } from './TreeAttachments.tsx';
import { FileIcon } from '../attachments/attachment-ui.tsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type DragEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FileText,
  Folder,
  Image,
  LayoutGrid,
  Paperclip,
  TableProperties,
} from 'lucide-react';
import type { Entry } from '../../../shared/contracts.ts';
import { readLocal, useLocal, writeLocal } from '../../lib/local.ts';
import { TreeOptions, type BeginFile } from './TreeTools.tsx';
import { under, attachmentType, type MoveRequest } from '../../../shared/file-management.ts';
import type { FileAction } from './FileActions.tsx';

type Props = {
  entries: Entry[];
  active?: string;
  starMany?: (items: string[]) => void;
  open: (path: string) => void;
  action: FileAction | null;
  choose: (action: FileAction | null) => void;
  move: (request: MoveRequest) => void;
  busy: boolean;
  error: string;
  root: string;
  begin: BeginFile;
  creating?: { parent: string; node: ReactNode };
};

const type = 'application/x-mynode-file';
export function FileTree(props: Props) {
  const { root, entries, active, creating, move, busy } = props;
  const { filter: attachmentFilter } = useTreeAttachments(root);
  const activeTypes = attachmentFilter.enabled ? attachmentFilter.types.join(',') : '';
  const filtered = useMemo(() => filterTreeAttachments(entries, attachmentFilter), [entries, activeTypes]);
  const [folds, setFolds] = useLocal<string[]>('tree-fold:' + root, []);
  const [sort] = useLocal('sort:' + root, 0);
  const [dates, setDates] = useState<Record<string, [number, number]>>({});
  const [point, setPoint] = useState<{ x: number; y: number }>();
  const [over, mark] = useState<string | null>(null);
  const drag = useRef('');
  const oldActive = useRef(active);
  const [revealTarget, setRevealTarget] = useState<{ path: string; focus: boolean }>();
  const folded = useMemo(() => new Set(folds), [JSON.stringify(folds)]);
  useEffect(() => {
    if (sort < 2) return;
    let alive = true;
    hostPlatform.vault
      .fileDates(root)
      .then((v) => {
        if (alive) setDates(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [entries, root, sort]);
  function reveal(path?: string, focus = false) {
    if (path) {
      const key = 'tree-fold:' + root;
      const previous = readLocal<string[]>(key, []);
      const next = previous.filter((f) => !under(path, f));
      if (previous.length !== next.length) writeLocal(key, next);
    }
    if (path) setRevealTarget({ path, focus });
  }
  useLayoutEffect(() => {
    const locate = (e?: Event) => {
      const path = (e as CustomEvent | undefined)?.detail;
      if (typeof path === 'string') {
        filter('');
        reveal(path, true);
      } else reveal(active);
    };
    if (oldActive.current !== active && readLocal('locate:' + root, true)) locate();
    if (active) oldActive.current = active;
    window.addEventListener('reveal-note', locate);
    return () => window.removeEventListener('reveal-note', locate);
  }, [root, active]);
  useLayoutEffect(() => {
    if (creating?.parent) reveal(creating.parent);
  }, [creating?.parent]);
  useEffect(() => {
    if (!over || !folded.has(over)) return;
    const timer = setTimeout(() => setFolds(folds.filter((p) => p !== over)), 500);
    return () => clearTimeout(timer);
  }, [over, JSON.stringify(folds)]);
  function drop(e: DragEvent, folder: string, commit = false) {
    if (!e.dataTransfer.types.includes(type)) return;
    e.preventDefault();
    e.stopPropagation();
    const from = drag.current;
    if (!from || busy || under(folder, from) || from.split('/').slice(0, -1).join('/') === folder) {
      e.dataTransfer.dropEffect = 'none';
      mark(null);
      return;
    }
    e.dataTransfer.dropEffect = 'move';
    if (!commit) {
      mark(folder);
      return;
    }
    mark(null);
    drag.current = '';
    move({ from, folder, name: from.split('/').at(-1)! });
  }
  const sorted = useMemo(() => {
    const order = (items: Entry[]): Entry[] =>
      items
        .map((i) => (i.children ? { ...i, children: order(i.children) } : i))
        .sort((a, b) => {
          if (!!a.children !== !!b.children) return a.children ? -1 : 1;
          const byName = a.name.localeCompare(b.name, 'zh-CN', { numeric: true }) || a.path.localeCompare(b.path);
          if (sort < 2) return sort ? -byName : byName;
          const idx = sort < 4 ? 0 : 1;
          return ((dates[a.path]?.[idx] ?? 0) - (dates[b.path]?.[idx] ?? 0)) * (sort % 2 ? 1 : -1) || byName;
        });
    return sort ? order(filtered) : filtered;
  }, [sort, dates, filtered]);
  const [q, filter] = useState(''),
    [multi, pick] = useState<string[]>([]),
    [dest, preview] = useState<string | null>(null);
  function search(list: Entry[], term = q.trim().toLowerCase()): Entry[] {
    const items: Entry[] = [];
    for (const item of list) {
      if (item.name.toLowerCase().includes(term)) {
        items.push(item);
        continue;
      }
      if (!item.children) continue;
      const children = search(item.children, term);
      if (children.length) items.push({ ...item, children });
    }
    return items;
  }
  const tree = useMemo(() => (q ? search(sorted) : sorted), [q, sorted]);
  const flat = useMemo(() => treeRows(tree, q ? undefined : folded), [tree, folded, q]);
  // A frame callback can run before React has mounted a distant row. Pin it
  // until the commit that actually contains it, then scroll and transfer focus.
  useLayoutEffect(() => {
    if (!revealTarget) return;
    const row = document.querySelector<HTMLElement>(
      '.file-window [data-item="' + CSS.escape(revealTarget.path) + '"]',
    );
    if (!row) return;
    if (revealTarget.focus) row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'nearest' });
    setRevealTarget(undefined);
  }, [flat, revealTarget]);
  const selecting = multi.length !== 0;
  const all = useMemo(() => (selecting ? treeRows(entries) : []), [entries, selecting]);
  const picked = useMemo(() => topLevelPicks(multi, all), [multi, all]);
  const anchor = useRef('');
  useLayoutEffect(() => {
    // Hidden files must not remain selected or reappear in a later batch operation.
    if (!multi.length && !anchor.current) return;
    const visiblePaths = new Set(flat.map((entry) => entry.path));
    const remaining = multi.filter((path) => visiblePaths.has(path));
    if (remaining.length !== multi.length) {
      pick(remaining);
      preview(null);
    }
    if (!visiblePaths.has(anchor.current)) anchor.current = '';
  }, [activeTypes]);
  function choose(p: string, ctrl: boolean, shift: boolean) {
    preview(null);
    if (shift) {
      const i = flat.findIndex((f) => f.path === anchor.current),
        j = flat.findIndex((f) => f.path === p);
      if (i >= 0 && j >= 0) {
        pick(flat.slice(Math.min(i, j), Math.max(i, j) + 1).map((f) => f.path));
        return true;
      }
    }
    anchor.current = p;
    if (ctrl) {
      pick(multi.includes(p) ? multi.filter((f) => f !== p) : [...multi, p]);
      return true;
    }
    pick([]);
    return false;
  }
  const selected = useMemo(() => new Set(multi), [multi]);
  const state = {
    multi: selected,
    choose,
    folded: q ? new Set<string>() : folded,
    over,
    drop,
    drag,
    toggle: (p: string) => {
      if (folded.has(p)) void hostPlatform.library.prioritize(p);
      setFolds(folded.has(p) ? folds.filter((i) => i !== p) : [...folds, p]);
    },
  };
  return (
    <div
      className={'file-scroll' + (over === '' ? ' file-drop-root' : '')}
      onContextMenu={(e) => {
        if (e.defaultPrevented || (e.target as Element).closest('input,select')) return;
        e.preventDefault();
        setPoint({ x: e.clientX, y: e.clientY });
      }}
      onDragOver={(e) => drop(e, '')}
      onDrop={(e) => drop(e, '', true)}
      onDragEnd={() => {
        mark(null);
        drag.current = '';
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) mark(null);
      }}
    >
      <div className="tree-filter">
        <input
          className="dt-input"
          type="search"
          value={q}
          placeholder={tr('files.filterFiles')}
          aria-label={tr('files.filterFiles2')}
          onChange={(e) => {
            filter(e.target.value);
            if (!e.target.value) reveal(active);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              filter('');
              pick([]);
              reveal(active);
            }
          }}
        />
      </div>
      {!!picked.length && (
        <div className="tree-batch">
          <b>{tr('database.selected')} {picked.length} {tr('editor.items')}</b>
          <button onClick={() => void hostPlatform.shell.copyCode(picked.join('\n'))}>{tr('files.copyPath')}</button>
          <button onClick={() => props.starMany?.(picked.filter((p) => /\.(md|canvas|base)$/i.test(p)))}>
            {tr('files.bookmarkedDocuments')}
          </button>
          <button onClick={() => preview('')}>{tr('files.movePreview')}</button>
          <button onClick={() => pick([])}>{tr('common.cancel')}</button>
          {dest !== null && (
            <>
              <select className="dt-input" value={dest} onChange={(e) => preview(e.target.value)}>
                <option value="">{tr('files.root')}</option>
                {all
                  .filter((e) => e.children)
                  .map((e) => (
                    <option key={e.path}>{e.path}</option>
                  ))}
              </select>
              {picked.map((p) => {
                const name = p.split('/').at(-1)!,
                  target = (dest ? dest + '/' : '') + name;
                return (
                  <p key={p}>
                    {p} → {target}　
                    {under(dest, p)
                      ? tr('files.cannotMoveIntoItself')
                      : all.some((f) => f.path.toLowerCase() === target.toLowerCase()) ||
                          picked.filter((f) => f.split('/').at(-1)!.toLowerCase() === name.toLowerCase()).length >
                            1
                        ? tr('files.nameConflict')
                        : tr('files.readyToMove')}
                  </p>
                );
              })}
              <small>{tr('files.previewOnlyFilesStayInPlace')}</small>
            </>
          )}
        </div>
      )}
      {!creating?.parent && creating?.node}
      {!filtered.length && !creating && (
        <p className="side-empty">
          {entries.length ? tr('files.noVisibleNotesUseThePaperclipTo') : tr('files.noNotesOrCanvasesYet')}
        </p>
      )}
      {point && (
        <TreeOptions
          root={root}
          entries={entries}
          begin={props.begin}
          point={point}
          close={() => setPoint(undefined)}
        />
      )}
      <Rows {...props} entries={flat} reveal={revealTarget?.path} state={state} />
      {over !== null && <div className="drop-root-label">{tr('files.moveToVaultRoot')}</div>}
    </div>
  );
}

type RowsProps = Props & {
  reveal?: string;
  state: {
    multi: Set<string>;
    choose: (p: string, ctrl: boolean, shift: boolean) => boolean;
    folded: Set<string>;
    over: string | null;
    drop: (e: DragEvent, folder: string, commit?: boolean) => void;
    drag: { current: string };
    toggle: (path: string) => void;
  };
};
function Rows({ entries, reveal, state, ...props }: RowsProps) {
  const { active, open, action, choose, move, busy, error } = props;
  const restoreRow = useRef<HTMLLIElement | null>(null);
  useLayoutEffect(() => {
    // 取消改名后在同一轮渲染恢复焦点，避免稍后抢走新打开的菜单焦点。
    restoreRow.current?.querySelector<HTMLButtonElement>('.file-row')?.focus({ preventScroll: true });
    restoreRow.current = null;
  }, [action]);
  const { ref, slots, setFocus, navigate } = useTreeWindow(entries, {
    active,
    reveal,
    drag: state.drag.current,
    creating: props.creating?.parent,
    action: action && 'entry' in action ? action.entry.path : undefined,
  });
  return (
    <ul
      ref={ref}
      className="files file-window"
      onKeyDown={navigate}
      onFocusCapture={(event) =>
        setFocus((event.target as HTMLElement).closest<HTMLElement>('li[data-path]')?.dataset.path)
      }
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocus(undefined);
      }}
    >
      {slots.map((slot) => {
        if (typeof slot !== 'number')
          return (
            <li
              aria-hidden="true"
              key={'gap:' + slot.start}
              style={{ height: 'calc(' + slot.skip + ' * var(--row-height,34px))' }}
            />
          );
        const entry = entries[slot];
        const depth = entry.path.split('/').length - 1;
        const attachment = attachmentType(entry.path);
        const Icon = entry.children
          ? Folder
          : /\.canvas$/i.test(entry.path)
            ? LayoutGrid
            : /\.base$/iu.test(entry.path)
              ? TableProperties
              : attachment === 'image'
                ? Image
                : attachment
                  ? Paperclip
                  : FileText;
        const expanded = !!entry.children && !state.folded.has(entry.path);
        const editing = action?.kind === 'rename' && action.entry.path === entry.path;
        const menuOpen = action?.kind === 'menu' && action.entry.path === entry.path;
        const leaf = editing ? entry.path.split('/').at(-1)! : '';
        const paddingLeft = (entry.children ? 10 : 23) + depth * 16;

        function showMenu(
          trigger: HTMLElement,
          point?: { clientX: number; clientY: number },
          confirmDelete = false,
        ) {
          const rect = trigger.getBoundingClientRect();
          const mouse = point && (point.clientX || point.clientY);
          choose({
            kind: 'menu',
            entry,
            trigger,
            confirmDelete,
            x: mouse ? point.clientX : rect.right,
            y: mouse ? point.clientY : rect.top,
          });
        }

        return (
          <li key={entry.path} data-path={entry.path} aria-posinset={slot + 1} aria-setsize={entries.length}>
            {editing ? (
              <div className="file-rename">
                <div className="file-rename-row" style={{ paddingLeft }}>
                  <Icon size={15} />
                  <input
                    aria-label={tr('files.rename')}
                    autoFocus
                    defaultValue={leaf}
                    readOnly={busy}
                    maxLength={120}
                    onFocus={({ currentTarget }) => {
                      const dot = leaf.lastIndexOf('.');
                      currentTarget.setSelectionRange(0, !entry.children && dot > 0 ? dot : leaf.length);
                    }}
                    onBlur={() => {
                      if (!busy) choose(null);
                    }}
                    onChange={() => {
                      if (error) choose(action);
                    }}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing || busy || !['Escape', 'Enter'].includes(event.key))
                        return;
                      event.preventDefault();
                      const name = event.currentTarget.value.trim();
                      if (event.key === 'Enter' && name && name !== leaf) {
                        move({ from: entry.path, folder: entry.path.split('/').slice(0, -1).join('/'), name });
                      } else {
                        restoreRow.current = event.currentTarget.closest('li');
                        choose(null);
                      }
                    }}
                  />
                </div>
                {error && <p role="alert">{uiMessage(error)}</p>}
              </div>
            ) : (
              <div
                className={'file-entry' + (menuOpen ? ' menu-open' : '')}
                onContextMenu={(event) => {
                  event.preventDefault();
                  showMenu((event.target as Element).closest('button') ?? event.currentTarget, event);
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
                  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                    event.preventDefault();
                    showMenu(event.target as HTMLElement);
                  } else if (!event.shiftKey && (event.key === 'F2' || event.key === 'Delete')) {
                    event.preventDefault();
                    if (event.key === 'F2') choose({ kind: 'rename', entry });
                    else showMenu(event.target as HTMLElement, undefined, true);
                  }
                }}
              >
                <button
                  type="button"
                  data-item={entry.path}
                  className={
                    'file-row' +
                    (state.multi.has(entry.path) ? ' batch-picked' : '') +
                    (entry.children ? ' folder-row' : '') +
                    (entry.path === active ? ' selected' : '')
                  }
                  aria-expanded={entry.children ? expanded : undefined}
                  aria-current={entry.path === active ? 'page' : undefined}
                  title={entry.path}
                  style={{ paddingLeft }}
                  draggable={!busy}
                  data-drop={state.over === entry.path || undefined}
                  onDragStart={(e) => {
                    state.drag.current = entry.path;
                    e.dataTransfer.setData(type, entry.path);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) =>
                    state.drop(e, entry.children ? entry.path : entry.path.split('/').slice(0, -1).join('/'))
                  }
                  onDrop={(e) =>
                    state.drop(e, entry.children ? entry.path : entry.path.split('/').slice(0, -1).join('/'), true)
                  }
                  onClick={(e) => {
                    if (!state.choose(entry.path, e.ctrlKey || e.metaKey, e.shiftKey))
                      entry.children ? state.toggle(entry.path) : open(entry.path);
                  }}
                >
                  {entry.children && (expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
                  {attachment && !entry.children ? <FileIcon path={entry.path} /> : <Icon size={15} />}
                  <span>{entry.name}</span>
                </button>
                <button
                  type="button"
                  className="icon-button file-entry-menu"
                  aria-label={tr('files.fileActions2') + ' ' + entry.path}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  title={tr('files.fileActions')}
                  onClick={(event) => showMenu(event.currentTarget)}
                >
                  <Ellipsis size={15} />
                </button>
              </div>
            )}
            {expanded && props.creating?.parent === entry.path && props.creating.node}
          </li>
        );
      })}
    </ul>
  );
}
