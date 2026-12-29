import { tr, uiMessage } from '../../../i18n/index.ts';
import { PaneButtons, type OpenPane } from '../tabs/PaneButtons.tsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { DesktopApi } from '../../../shared/contracts.ts';
import { treeFolders, foldTree, type BeginFile } from './TreeTools.tsx';
import {
  Copy,
  Files,
  FolderOpen,
  Link2,
  LayoutGrid,
  TableProperties,
  PanelTopOpen,
  ChevronsUpDown,
  ChevronsDownUp,
  ChevronRight,
  FilePlus2,
  Folder,
  FolderPlus,
  FolderInput,
  Pencil,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { Entry } from '../../../shared/contracts.ts';
import { under, type MoveRequest } from '../../../shared/file-management.ts';
import type { FileAction, FileMenuAction } from './FileActions.tsx';

type Props = {
  action: FileMenuAction;
  entries: Entry[];
  favorites: string[];
  busy: boolean;
  error: string;
  choose: (action: FileAction | null) => void;
  root: string;
  begin: BeginFile;
  fileTool: (path: string, tool: Parameters<DesktopApi['fileTool']>[2]) => void;
  pane: OpenPane;
  openTab: (path: string) => void;
  toggleFavorite: (path: string) => void;
  move: (request: MoveRequest) => void;
  trash: (path: string) => void;
};

function destinations(entries: Entry[], from: string) {
  const parent = from.split('/').slice(0, -1).join('/');
  const result: string[] = parent ? [''] : [];
  function visit(items: Entry[]) {
    for (const item of items) {
      if (!item.children || under(item.path, from)) continue;
      if (item.path !== parent) result.push(item.path);
      visit(item.children);
    }
  }
  visit(entries);
  return result;
}

// 菜单位于文件树滚动区外，避开窗口标题栏。右侧空间不足时将子菜单放到左侧。
function place(panel: HTMLElement, x: number, y: number, parent?: DOMRect) {
  const { width, height } = panel.getBoundingClientRect();
  const right = window.innerWidth - width - 6;
  if (parent && x > right) x = parent.left - width + 1;
  panel.style.left = Math.max(6, Math.min(x, right)) + 'px';
  panel.style.top = Math.max(46, Math.min(y, window.innerHeight - height - 6)) + 'px';
}

export function FileContextMenu({
  action,
  entries,
  favorites,
  busy,
  error,
  choose,
  root,
  begin,
  fileTool,
  openTab,
  pane,
  toggleFavorite,
  move,
  trash,
}: Props) {
  const { entry, trigger, confirmDelete } = action;
  const { path } = entry;
  const favorite = favorites.includes(path);
  const folders = useMemo(() => destinations(entries, path), [entries, path]);
  const panel = useRef<HTMLDivElement>(null);
  const submenu = useRef<HTMLDivElement>(null);
  const moveButton = useRef<HTMLButtonElement>(null);
  const hideFolders = useRef<number | undefined>(undefined);
  const [moving, setMoving] = useState<'hover' | 'focus' | null>(null);

  useLayoutEffect(() => {
    const menu = panel.current!;
    place(menu, action.x, action.y);
    if (submenu.current && moveButton.current) {
      const rect = menu.getBoundingClientRect();
      place(submenu.current, rect.right - 1, moveButton.current.getBoundingClientRect().top - 5, rect);
    }
  }, [action, moving, error, folders]);

  useLayoutEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, [action, error]);

  useLayoutEffect(() => {
    if (moving === 'focus') submenu.current?.querySelector('button')?.focus();
    return () => window.clearTimeout(hideFolders.current);
  }, [moving]);

  useEffect(() => {
    function outside(event: Event) {
      if (!panel.current?.contains(event.target as Node)) choose(null);
    }
    function dismiss() {
      choose(null);
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', outside, true);
    window.addEventListener('blur', dismiss);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', outside, true);
      window.removeEventListener('blur', dismiss);
      window.removeEventListener('resize', dismiss);
    };
  }, [choose]);

  function close() {
    choose(null);
    trigger.focus({ preventScroll: true });
  }

  function confirmTrash() {
    setMoving(null);
    choose({ ...action, confirmDelete: true });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || busy) return;
    const { key } = event;
    const inSubmenu = submenu.current?.contains(event.target as Node);
    if (moving && (key === 'ArrowLeft' || key === 'Escape')) {
      setMoving(null);
      moveButton.current?.focus();
    } else if (key === 'Escape' || key === 'Tab') close();
    else if (!confirmDelete && key === 'F2') choose({ kind: 'rename', entry });
    else if (!confirmDelete && key === 'Delete') confirmTrash();
    else if (key === 'ArrowRight' && event.target === moveButton.current) setMoving('focus');
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      const current = inSubmenu ? submenu.current! : panel.current!;
      const items = [...current.querySelectorAll<HTMLButtonElement>(':scope > button:enabled')];
      const index = items.findIndex((item) => item === event.target);
      const next =
        key === 'Home'
          ? 0
          : key === 'End'
            ? items.length - 1
            : key === 'ArrowDown'
              ? (index + 1) % items.length
              : (index <= 0 ? items.length : index) - 1;
      if (!inSubmenu) setMoving(null);
      items[next]?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div
      ref={panel}
      className="file-context-menu"
      role="menu"
      aria-label={tr('files.fileActions')}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      onPointerMove={(event) => {
        if (!moving || busy) return;
        // 允许鼠标斜穿相邻菜单项，停在其他操作上时才收起目录。
        window.clearTimeout(hideFolders.current);
        const button = (event.target as Element).closest('button');
        if (button?.parentElement === panel.current && button !== moveButton.current) {
          hideFolders.current = window.setTimeout(() => {
            if (submenu.current?.contains(document.activeElement)) moveButton.current?.focus();
            setMoving(null);
          }, 250);
        }
      }}
    >
      {confirmDelete ? (
        <>
          <p className="file-trash-hint">{tr('files.move')}{entry.name}{tr('files.toTrash')}</p>
          <button type="button" role="menuitem" disabled={busy} onClick={close}>
            <X />
            {tr('common.cancel')}
          </button>
          <button type="button" role="menuitem" className="danger" disabled={busy} onClick={() => trash(path)}>
            <Trash2 />
            {tr('files.confirmMoveToTrash')}
          </button>
        </>
      ) : (
        <>
          {entry.children ? (
            <>
              <button type="button" role="menuitem" disabled={busy} onClick={() => begin('new', path)}>
                <FilePlus2 />
                {tr('files.newNoteHere')}
              </button>
              <button type="button" role="menuitem" disabled={busy} onClick={() => begin('folder', path)}>
                <FolderPlus />
                {tr('files.newFolderHere')}
              </button>
              <button role="menuitem" onClick={() => begin('base', path)}>
                <TableProperties />
                {tr('common.newBase')}
              </button>
              <button role="menuitem" onClick={() => begin('canvas', path)}>
                <LayoutGrid />
                {tr('common.newCanvas')}
              </button>
              <hr />
              <button
                role="menuitem"
                onClick={() => {
                  foldTree(root, treeFolders(entries), path, false);
                  close();
                }}
              >
                <ChevronsUpDown />
                {tr('files.expandAllSubfolders')}
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  foldTree(root, treeFolders(entries), path, true);
                  close();
                }}
              >
                <ChevronsDownUp />
                {tr('files.collapseAllSubfolders')}
              </button>
              <hr />
            </>
          ) : (
            /\.(md|canvas)$/iu.test(path) && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => {
                    toggleFavorite(path);
                    close();
                  }}
                >
                  <Star fill={favorite ? 'currentColor' : 'none'} />
                  {favorite ? tr('editor.removeBookmark') : tr('editor.addBookmark')}
                </button>
                <hr />
              </>
            )
          )}
          <button type="button" role="menuitem" disabled={busy} onClick={() => choose({ kind: 'rename', entry })}>
            <Pencil />
            {tr('files.rename')}<kbd aria-hidden="true">F2</kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            ref={moveButton}
            disabled={busy || !folders.length}
            aria-haspopup="menu"
            aria-expanded={!!moving}
            title={folders.length ? undefined : tr('files.noOtherFoldersAvailable')}
            onPointerEnter={() => {
              if (!busy && folders.length) setMoving('hover');
            }}
            onClick={() => setMoving('focus')}
          >
            <FolderInput />
            {tr('files.moveToFolder')}
            <ChevronRight className="file-menu-arrow" />
          </button>
          <hr />
          {!entry.children && (
            <>
              {/\.(md|canvas|base)$/iu.test(path) && (
                <button
                  role="menuitem"
                  onClick={() => {
                    close();
                    openTab(path);
                  }}
                >
                  <PanelTopOpen />
                  {tr('files.openInNewTab')}
                </button>
              )}
              <PaneButtons
                path={path}
                open={(p, side) => {
                  close();
                  pane(p, side);
                }}
              />
              <button role="menuitem" disabled={busy} onClick={() => fileTool(path, 'duplicate')}>
                <Files />
                {tr('files.duplicate')}
              </button>
              {/\.md$/iu.test(path) && (
                <button role="menuitem" onClick={() => fileTool(path, 'link')}>
                  <Link2 />
                  {tr('files.copyNoteLink')}
                </button>
              )}
            </>
          )}
          <button role="menuitem" onClick={() => fileTool(path, 'relative')}>
            <Copy />
            {tr('files.copyRelativePath')}
          </button>
          <button role="menuitem" onClick={() => fileTool(path, 'absolute')}>
            <Copy />
            {tr('files.copyAbsolutePath')}
          </button>
          <button role="menuitem" onClick={() => fileTool(path, 'reveal')}>
            <FolderOpen />
            {tr('files.showInFileManager')}
          </button>
          <hr />
          <button type="button" role="menuitem" className="danger" disabled={busy} onClick={confirmTrash}>
            <Trash2 />
            {tr('files.moveToTrash')}<kbd aria-hidden="true">Del</kbd>
          </button>
          {moving && (
            <div ref={submenu} className="file-context-menu file-folder-menu" role="menu" aria-label={tr('files.destinationFolder')}>
              {folders.map((folder) => (
                <button
                  key={folder}
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  title={folder || tr('files.vaultRoot')}
                  onClick={() => {
                    setMoving(null);
                    move({ from: path, folder, name: path.split('/').at(-1)! });
                  }}
                >
                  <Folder />
                  <span>{folder || tr('files.vaultRoot')}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{uiMessage(error)}</p>}
    </div>
  );
}
