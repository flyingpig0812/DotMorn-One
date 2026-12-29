import { tr } from '../../../i18n/index.ts';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, Combine } from 'lucide-react';
import type { EditorView } from 'codemirror';
import type { NoteChoice, IndexState } from '../../../shared/contracts.ts';
import { GroupTabs } from '../workspace/GroupTabs.tsx';
import { type TabHistory } from '../../../shared/workspace-view.ts';
import { NoteHeader } from '../editor/NoteHeader.tsx';
import type { WorkTab } from '../../../shared/workbench.ts';
import { Editor, lockEditor, format } from '../editor/EditorEntry.tsx';
import { EditorToolbar } from '../editor/EditorToolbar.tsx';
import { wikiResolver } from '../../../shared/knowledge.ts';
import { SaveStatus, ConflictCompare } from '../editor/SaveStatus.tsx';

import { api, pageStatus, type Group, type Panes, dirty, base, fresh, read } from './usePanes.ts';
export { pageStatus, usePanes, savedPanes, type SavedPanes } from './usePanes.ts';
const Preview = lazy(() => import('../editor/Preview.tsx').then((m) => ({ default: m.Preview })));
const Canvas = lazy(() => import('../canvas/CanvasView.tsx').then((m) => ({ default: m.CanvasView })));
const Base = lazy(() => import('../bases/BaseView.tsx').then((m) => ({ default: m.BaseView })));
export function PaneLayout({
  panes: p,
  tabHost,
  children,
  notes,
  main,
  mainText,
  join,
  run,
  busy,
  open,
  hidden,
  index,
  attachments,
  refresh,
  closePage,
  tabHistory,
  star,
  favorites,
  history,
  followLink,
  followWiki,
}: {
  tabHost: HTMLDivElement | null;
  closePage: (id: string, path: string, how?: string) => void;
  tabHistory: TabHistory;
  star: (path: string) => void;
  favorites: string[];
  history: (path: string) => void;
  followLink: (href: string, path: string, doc: Document) => void;
  followWiki: (target: string) => void;
  panes: Panes;
  children: ReactNode;
  notes: NoteChoice[];
  main?: string;
  mainText?: string;
  join: (paths: string[]) => Promise<boolean>;
  run: (fn: () => Promise<void>) => void;
  busy: boolean;
  open: (path: string) => Promise<void>;
  hidden: boolean;
  index: IndexState | null;
  attachments: (files: File[], v: EditorView, pos?: number) => void;
  refresh: () => Promise<void>;
}) {
  const { layout, split } = p,
    vertical = split?.side === 'bottom';
  const host = useRef<HTMLDivElement>(null);
  const [compact, narrow] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => narrow(e.contentRect.width < 600));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  function close(g: Group, merge = false, path?: string) {
    run(async () => {
      if (!(await p.save(g.id, path))) return;
      const list = g.pages.filter((t) => !path || t.path === path).map((t) => t.path);
      if (merge && !(await join(list))) return;
      p.mapPaths((t) => (list.includes(t) ? null : t));
    });
  }
  useEffect(() =>
    api.onPaneClose((id) => {
      const g = p.current.current.groups.find((t) => t.id === id);
      if (g) close(g);
    }),
  );
  function render(g: Group) {
    const item = g.pages.find((page) => page.path === g.active)!;
    const { path, text } = item,
      mode = item.mode ?? '即时预览';
    const tabs: WorkTab[] = g.pages.map((t) => ({
      id: t.key,
      path: t.path,
      kind: base(t.path) ? 'base' : 'document',
      pinned: t.pinned,
    }));
    const byTab = (tab: WorkTab) => g.pages.find((t) => t.key === tab.id)!;
    const link = (href: string) => followLink(href, path, g.win?.document ?? document);
    const editor = () => p.editors.current.get(g.id);
    const shared = main === path;
    const save = () =>
      run(async () => {
        if (await p.save(g.id, path, false, true)) await refresh();
      });
    const head = (
      <div className="pane-head">
        <GroupTabs
          paths={Array.from(new Set([...notes.map((n) => n.path), ...g.pages.map((t) => t.path)]))}
          conflicts={new Set(g.pages.filter((t) => t.conflict).map((t) => t.key))}
          tabs={tabs}
          active={item.key}
          dirty={new Set(g.pages.filter(dirty).map((t) => t.key))}
          busy={busy}
          activate={(tab) => p.locate(byTab(tab).path)}
          close={(tab, how) => closePage(g.id, byTab(tab).path, how)}
          reorder={(list) =>
            p.set({
              groups: p.current.current.groups.map((t) =>
                t.id !== g.id ? t : { ...t, pages: list.map((tab) => ({ ...byTab(tab), pinned: tab.pinned })) },
              ),
            })
          }
          tabHistory={tabHistory}
        />
        {!g.win && (
          <button title={tr('navigation.swapPositions')} onClick={() => p.set({ reverse: !layout.reverse })}>
            <ArrowLeftRight size={15} />
          </button>
        )}
        <button title={g.win ? tr('navigation.moveToMainWindow') : tr('navigation.mergeEditorGroups')} disabled={busy} onClick={() => close(g, true)}>
          <Combine size={15} />
        </button>
      </div>
    );
    const body = (
      <section
        key={g.id}
        className={'work aux-group' + (g.win ? ' popped' : '')}
        aria-label={tr('navigation.secondEditorGroup')}
        onFocusCapture={() => p.focus(g.id)}
        onPointerDownCapture={() => p.focus(g.id)}
      >
        {!g.win && !vertical && !compact && !hidden && tabHost ? createPortal(head, tabHost) : head}
        {!base(path) && (
          <NoteHeader
            path={path}
            busy={busy}
            dirty={dirty(item)}
            blocked={!!item.conflict || shared}
            favorite={favorites.includes(path)}
            star={() => star(path)}
            mode={mode}
            change={(mode) => p.update(item, { mode }, true)}
            history={() => history(path)}
            save={save}
          />
        )}
        {!shared && (item.error || (item.manualOnly && dirty(item))) && (
          <div className={item.error ? 'banner error save-failure' : 'draft-banner'}>
            <span>{item.error || tr('navigation.changesLoadedSaveToWriteThemTo')}</span>
            {item.conflict ? (
              <ConflictCompare file={path} text={text} root={layout.root} />
            ) : (
              item.error &&
              dirty(item) && (
                <button className="button" disabled={busy} onClick={save}>
                  {tr('editor.retrySave')}
                </button>
              )
            )}
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const name = '恢复-' + Date.now();
                  if (/\.canvas$/i.test(path)) await api.createCanvas(name, text);
                  else await api.create(name, text);
                  const disk = await read(path);
                  p.auto.forget(item.key);
                  if (disk) p.update(item, fresh(path, disk));
                  else p.removed(path);
                  await refresh();
                })
              }
            >
              {tr('editor.saveACopy')}
            </button>
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (dirty(item) && !confirm(tr('navigation.discardThisPaneSDraftAndReload'))) return;
                  const n = await read(path);
                  p.auto.forget(item.key);
                  if (n) p.update(item, fresh(path, n));
                  else p.removed(path);
                })
              }
            >
              {tr('editor.reloadFromDisk')}
            </button>
          </div>
        )}
        <Suspense fallback="加载中…">
          {base(path) ? (
            <Base
              root={layout.root}
              path={path}
              index={index}
              busy={busy}
              open={open}
              save={async (c) => {
                const r = await api.setNoteProperty({ ...c, root: layout.root });
                await refresh();
                return r;
              }}
              onBatchSaved={refresh}
            />
          ) : /\.canvas$/i.test(path) ? (
            <Canvas
              text={shared ? (mainText ?? text) : text}
              notes={notes}
              change={(text) => p.update(item, { text })}
              disabled={busy || shared}
              openFile={open}
              openLink={(url) => void api.openLink(url)}
              loadImage={(file) => api.image('root.md', file)}
            />
          ) : shared ? (
            <div className="preview">
              {tr('navigation.compareEditInMainGroup')}<pre>{mainText ?? text}</pre>
            </div>
          ) : (
            <>
              {mode !== '阅读' && (
                <EditorToolbar
                  disabled={busy}
                  act={(action) => {
                    const v = editor();
                    if (v) {
                      const err = format(v, action);
                      if (err) p.notify(err);
                    }
                  }}
                />
              )}
              <div className={'document ' + (mode === '分栏' ? 'split' : '')}>
                <Editor
                  jump={
                    !busy && p.focusId === g.id ? p.jump.forEditor(layout.root, g.id, item.key, path) : undefined
                  }
                  location={[layout.root, path]}
                  key={item.key}
                  initial={text}
                  selection={item.selection}
                  hidden={mode === '阅读'}
                  live={mode === '即时预览'}
                  choices={notes}
                  onChange={(value) => {
                    const latest = p.owner(path)?.pages.find((t) => t.key === item.key);
                    if (latest) p.update(latest, { text: value });
                  }}
                  onAttachments={attachments}
                  loadImage={(href) => api.image(path, href)}
                  openLink={(kind, v) => {
                    if (/^https?:/i.test(v)) void api.openLink(v);
                    else if (kind === 'wiki') followWiki(v);
                    else link(v);
                  }}
                  onReady={(v, owner) => {
                    if (v) {
                      p.editors.current.set(g.id, v);
                      lockEditor(v, busy);
                    } else if (p.editors.current.get(g.id) === owner) p.editors.current.delete(g.id);
                  }}
                />
                {(mode === '阅读' || mode === '分栏') && (
                  <div className="preview">
                    <Preview
                      desktop={api}
                      root={layout.root}
                      note={path}
                      text={text}
                      openNote={link}
                      openWiki={followWiki}
                      resolveWiki={wikiResolver(notes)}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </Suspense>
        {g.win && (
          <footer className="status">
            <SaveStatus
              auto={p.auto}
              editor={base(path) ? undefined : item.key}
              normal={pageStatus(item)}
              error={item.error}
              retry={item.error && !item.conflict ? save : undefined}
            />
            <span>
              {path} · {text.length} {tr('common.characters')}
            </span>
          </footer>
        )}
      </section>
    );
    return g.win ? createPortal(body, g.win.document.body, g.id) : body;
  }
  const show = !!split && !hidden;
  const small = show && compact && !vertical;
  const second = small && p.focusId === 'split';
  return (
    <div ref={host} className={'pane-layout' + (vertical ? ' stacked' : '') + (layout.reverse ? ' reversed' : '')}>
      {small && (
        <button className="button switch-pane" onClick={() => p.focus(second ? '' : 'split')}>
          {second ? tr('navigation.mainEditorGroup') : tr('navigation.secondEditorGroup')}
        </button>
      )}
      <div
        className="primary-group"
        style={{ flex: show && !small ? '0 0 ' + layout.ratio + '%' : '1', display: second ? 'none' : undefined }}
        onFocusCapture={() => p.focus()}
        onPointerDownCapture={() => p.focus()}
      >
        {children}
      </div>
      {show && !small && (
        <div
          className="split-grip"
          role="separator"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const rect = host.current!.getBoundingClientRect(),
              part =
                100 * (vertical ? (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width);
            p.set({ ratio: Math.max(22, Math.min(78, layout.reverse ? 100 - part : part)) });
          }}
        />
      )}
      {layout.groups.map((g) =>
        g.win ? (
          render(g)
        ) : (
          <div key={g.id} className="secondary-group" hidden={!show || (small && !second)}>
            {render(g)}
          </div>
        ),
      )}
    </div>
  );
}
