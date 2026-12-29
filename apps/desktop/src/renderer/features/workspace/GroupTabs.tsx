import { tr, uiLabel } from '../../../i18n/index.ts';
import { LocationActions } from './LocationActions.tsx';
import { shortTitle } from '../../../shared/locations.ts';
import { List, ChevronRight } from 'lucide-react';
import { recentTabs, type TabHistory } from '../../../shared/workspace-view.ts';
import { PaneButtons, type OpenPane } from '../tabs/PaneButtons.tsx';
import { Popup } from '../../ui/Popup.tsx';
import { Pin } from 'lucide-react';
import { useState, useLayoutEffect, useRef } from 'react';
import type { WorkTab } from '../../../shared/workbench.ts';
import { FileText, LayoutGrid, Link2Off, Network, X, TableProperties } from 'lucide-react';

function tabTitle(tab: WorkTab) {
  if (tab.kind === 'home') return tr('common.newTab');
  if (tab.kind === 'graph') return tr('graph.graphView');
  if (tab.kind === 'tasks') return tr('navigation.tasks');
  if (tab.kind === 'properties') return tr('database.properties');
  if (tab.kind === 'broken-links') return tr('knowledge.brokenLinks');
  if (!('path' in tab)) return { assets: tr('files.attachments'), review: tr('search.vaultMaintenance'), share: tr('editor.importExport') }[tab.kind];
  return tab.path
    .split('/')
    .at(-1)!
    .replace(/\.(md|canvas|base)$/i, '');
}

export function GroupTabs({
  paths,
  conflicts,
  tabs,
  active,
  dirty,
  busy,
  activate,
  close,
  reorder,
  tabHistory,
  pane,
}: {
  paths?: string[];
  conflicts?: Set<string>;
  tabs: WorkTab[];
  active: string;
  dirty: boolean | Set<string>;
  busy: boolean;
  activate: (tab: WorkTab) => void;
  close: (tab: WorkTab, how?: 'one' | 'other' | 'right' | 'all') => void;
  reorder: (tabs: WorkTab[]) => void;
  tabHistory: TabHistory;
  pane?: OpenPane;
}) {
  const [menu, show] = useState<{ tab: WorkTab; x: number; y: number; owner: Document }>();
  const [picker, pop] = useState(false),
    [query, filter] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (picker) dialog.current?.showModal();
  }, [picker]);
  const results = tabs.filter(
    (t) => t.kind !== 'tasks' && ('path' in t ? t.path : tabTitle(t)).toLowerCase().includes(query.toLowerCase()),
  );
  function dismissPicker() {
    // 先退出原生模态状态，让浏览器把焦点交还给打开列表的按钮。
    dialog.current?.close();
    pop(false);
  }
  const choose = (t: WorkTab) => {
    dismissPicker();
    activate(t);
  };
  function pin(tab: WorkTab) {
    reorder(
      tabs
        .map((t) => (t === tab ? { ...t, pinned: !t.pinned } : t))
        .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned)),
    );
  }
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = strip.current;
    if (!element) return;
    const showActive = () => {
      const current = element.querySelector('.work-tab.active')?.getBoundingClientRect();
      if (!current) return;
      const bounds = element.getBoundingClientRect();
      if (current.left < bounds.left) element.scrollLeft -= bounds.left - current.left;
      else if (current.right > bounds.right) element.scrollLeft += current.right - bounds.right;
    };
    showActive();
    const observer = new ResizeObserver(showActive);
    observer.observe(element);
    return () => observer.disconnect();
  }, [active, tabs.length]);

  return (
    <>
      <div className="tab-strip" ref={strip} role="tablist" aria-label={pane ? tr('navigation.workspaceTabs') : tr('navigation.editorGroupTabs')}>
        {tabs
          .filter((tab) => tab.kind !== 'tasks')
          .map((tab) => {
            const Icon =
              tab.kind === 'properties' || tab.kind === 'base'
                ? TableProperties
                : tab.kind === 'broken-links'
                  ? Link2Off
                  : tab.kind === 'graph'
                    ? Network
                    : tab.kind === 'document' && /\.canvas$/i.test(tab.path)
                      ? LayoutGrid
                      : FileText;
            return (
              <div
                key={tab.id}
                draggable={!busy}
                onDragStart={(e) => e.dataTransfer.setData('mynode-tab', tab.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!busy) show({ tab, owner: e.currentTarget.ownerDocument, x: e.clientX, y: e.clientY });
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('mynode-tab')) e.preventDefault();
                }}
                onDrop={(e) => {
                  const at = tabs.findIndex((t) => t.id === e.dataTransfer.getData('mynode-tab'));
                  if (at < 0 || !!tabs[at].pinned !== !!tab.pinned) return;
                  const next = tabs.slice();
                  next.splice(tabs.indexOf(tab), 0, ...next.splice(at, 1));
                  reorder(next);
                }}
                className={'work-tab' + (tab.id === active ? ' active' : '')}
              >
                <button
                  type="button"
                  className="tab-label"
                  role="tab"
                  aria-selected={tab.id === active}
                  title={'path' in tab ? tab.path : tabTitle(tab)}
                  disabled={busy}
                  onClick={() => activate(tab)}
                >
                  {tab.kind !== 'document' || /\.canvas$/i.test(tab.path) ? (
                    <Icon size={14} aria-hidden="true" />
                  ) : null}
                  <span>
                    {'path' in tab
                      ? shortTitle(tab.path, paths ?? tabs.flatMap((t) => ('path' in t ? [t.path] : [])))
                      : tabTitle(tab)}
                  </span>
                  {(typeof dirty === 'boolean' ? tab.id === active && dirty : dirty.has(tab.id)) && (
                    <span className="dirty-dot" />
                  )}
                </button>
                {tab.pinned ? (
                  <button
                    type="button"
                    className="icon-button"
                    title={tr('navigation.unpin')}
                    disabled={busy}
                    onClick={() => pin(tab)}
                  >
                    <Pin size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="icon-button tab-close"
                    title={tr('files.close') + ' ' + tabTitle(tab)}
                    aria-label={tr('navigation.closeTab') + ' ' + tabTitle(tab)}
                    disabled={busy}
                    onClick={() => close(tab)}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            );
          })}
      </div>
      <button
        type="button"
        className="icon-button"
        title={tr('navigation.openTabs')}
        aria-haspopup="dialog"
        aria-expanded={picker}
        disabled={busy}
        onClick={() => {
          filter('');
          pop(true);
        }}
      >
        <List size={15} />
      </button>
      {picker && (
        <dialog
          aria-label={tr('navigation.openTabs')}
          aria-modal="true"
          className="dt-modal tab-picker"
          ref={dialog}
          onClose={() => pop(false)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
            // 搜索框有文字时，浏览器默认的 Esc 只会清空内容。
            e.preventDefault();
            e.stopPropagation();
            dismissPicker();
          }}
        >
          <div className="dt-row">
            <input
              className="dt-input"
              autoFocus
              type="search"
              placeholder={tr('navigation.searchOpenTabs')}
              value={query}
              onChange={(e) => filter(e.target.value)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === 'Enter' && results[0]) choose(results[0]);
              }}
            />
            <button type="button" onClick={dismissPicker}>
              {tr('files.close')}
            </button>
          </div>
          {results.map((t) => (
            <button
              type="button"
              key={t.id}
              className="dt-tab-result"
              aria-pressed={t.id === active}
              onClick={() => choose(t)}
            >
              {t.pinned ? tr('navigation.pinned') + ' ' : ''}
              {'path' in t ? t.path : tabTitle(t)}
              {(typeof dirty === 'boolean' ? t.id === active && dirty : dirty.has(t.id)) ? ' ' + tr('navigation.unsaved') : ''}
              {conflicts?.has(t.id) ? ' ' + tr('navigation.conflict') : ''}
            </button>
          ))}
        </dialog>
      )}
      {menu && (
        <Popup kind="tab" owner={menu.owner} title={tr('navigation.tabActions')} x={menu.x} y={menu.y} dismiss={() => show(undefined)}>
          {'path' in menu.tab && <LocationActions path={menu.tab.path} />}
          {pane && menu.tab.kind === 'document' && <PaneButtons path={menu.tab.path} open={pane} />}
          {'path' in menu.tab && (
            <button role="menuitem" onClick={() => pin(menu.tab)}>
              {menu.tab.pinned ? tr('navigation.unpin') : tr('navigation.pinTab')}
            </button>
          )}
          {(
            [
              ['one', '关闭当前标签页'],
              ['other', '关闭其他标签页'],
              ['right', '关闭右侧标签页'],
              ['all', '关闭全部未固定标签页'],
            ] as const
          ).map(([id, label]) => (
            <button
              role="menuitem"
              key={id}
              disabled={id === 'one' && menu.tab.pinned}
              onClick={() => close(menu.tab, id)}
            >
              {uiLabel(label)}
            </button>
          ))}
          <hr />
          <RecentMenu history={tabHistory} />
        </Popup>
      )}
    </>
  );
}

function RecentMenu({ history }: { history: TabHistory }) {
  const { rows, batch } = recentTabs(history.read());
  const [open, setOpen] = useState<'hover' | 'focus'>();
  const trigger = useRef<HTMLButtonElement>(null);
  const submenu = useRef<HTMLDivElement>(null);
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelHide = () => clearTimeout(hide.current);
  useLayoutEffect(() => {
    const button = trigger.current,
      panel = submenu.current;
    if (!open || !button || !panel) return;
    const parent = button.closest<HTMLElement>('[role=menu]')!;
    const win = button.ownerDocument.defaultView!;
    const place = () => {
      const rect = parent.getBoundingClientRect();
      const maxLeft = win.innerWidth - panel.offsetWidth - 6;
      const left = rect.right - 5 <= maxLeft ? rect.right - 5 : rect.left - panel.offsetWidth + 5;
      panel.style.left = Math.max(6, Math.min(left, maxLeft)) + 'px';
      panel.style.top =
        Math.max(44, Math.min(button.getBoundingClientRect().top - 5, win.innerHeight - panel.offsetHeight - 6)) +
        'px';
    };
    place();
    if (open === 'focus') panel.querySelector('button')?.focus();
    parent.addEventListener('scroll', place);
    return () => {
      cancelHide();
      parent.removeEventListener('scroll', place);
    };
  }, [open, rows.length, batch.length]);
  const empty = !rows.length;
  const paths = rows.map((row) => row.path);
  const shortcut = history.shortcut;
  return (
    <>
      <button
        role="menuitem"
        aria-label={tr('navigation.reopenClosedTab')}
        disabled={empty}
        onClick={() => history.reopen()}
        onFocus={() => setOpen(undefined)}
      >
        {tr('navigation.reopenClosedTab')}{shortcut && <kbd>{shortcut}</kbd>}
      </button>
      <div
        onPointerEnter={cancelHide}
        onPointerLeave={() => {
          if (open !== 'hover') return;
          cancelHide();
          hide.current = setTimeout(() => setOpen(undefined), 220);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' && e.target === trigger.current && !empty) {
            e.preventDefault();
            e.stopPropagation();
            setOpen('focus');
          } else if (open && (e.key === 'ArrowLeft' || e.key === 'Escape')) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(undefined);
            trigger.current?.focus();
          }
        }}
      >
        <button
          role="menuitem"
          ref={trigger}
          aria-haspopup="menu"
          aria-expanded={!!open}
          disabled={empty}
          onPointerEnter={() => {
            if (!empty && !open) setOpen('hover');
          }}
          onClick={(e) => {
            e.stopPropagation();
            setOpen('focus');
          }}
        >
          {tr('navigation.recentlyClosedTabs')}
          <ChevronRight className="file-menu-arrow" />
        </button>
        {open && !empty && (
          <div
            className="file-context-menu file-folder-menu tab-recent-menu"
            ref={submenu}
            role="menu"
            aria-label={tr('navigation.recentlyClosedTabs')}
          >
            {rows.map((row) => (
              <button key={row.path} role="menuitem" title={row.path} onClick={() => history.reopen([row])}>
                <FileText />
                <span>{shortTitle(row.path, paths)}</span>
              </button>
            ))}
            {batch.length > 1 && (
              <>
                <hr />
                <button role="menuitem" onClick={() => history.reopen(batch)}>
                  {tr('navigation.reopenLast')} {batch.length} {tr('navigation.tabs')}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}
