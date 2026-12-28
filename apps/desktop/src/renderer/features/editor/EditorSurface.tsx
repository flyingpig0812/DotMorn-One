import { platform as hostPlatform } from '../../../platform/index.ts';
import { ConflictCompare } from './SaveStatus.tsx';
import { loadFeature as lazy } from '../../lib/lazy-load.ts';
import { Suspense } from 'react';
import { Copy } from 'lucide-react';
import { Editor, lockEditor, format } from './EditorEntry.tsx';
import { NoteHeader } from './NoteHeader.tsx';
import { EditorToolbar } from './EditorToolbar.tsx';
import { attachmentType } from '../../../shared/file-management.ts';
import { describe } from '../../../shared/errors.ts';
import { desktop } from '../workspace/workbenchModel.ts';
import type { NavigationModel } from '../workspace/useNavigation.ts';
import type { DraftStateModel } from './useDraftState.ts';
import type { LayoutModel } from '../workspace/useLayout.tsx';
import type { KnowledgeStateModel } from '../knowledge/useKnowledgeState.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { WorkspaceModel } from '../workspace/useWorkspace.ts';
import type { DocumentSaveModel } from './useDocumentSave.ts';
import type { FileActionsModel } from '../files/useFileActions.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { LibraryUiModel } from '../workspace/useLibraryUi.ts';
import type { WorkspaceDerivedModel } from '../workspace/useWorkspaceDerived.ts';
import type { NoteLinksModel } from '../knowledge/useNoteLinks.ts';
const Preview = lazy(() => import('./Preview.tsx').then((module) => ({ default: module.Preview })));
const CanvasView = lazy(() =>
  import('../canvas/CanvasView.tsx').then((module) => ({ default: module.CanvasView })),
);
type Props = {
  routes: { navigationPort: NavigationModel };
  session: {
    draftStatePort: DraftStateModel;
    knowledgeStatePort: KnowledgeStateModel;
    tabStatePort: TabStateModel;
    workspaceStatePort: WorkspaceStateModel;
    libraryUiPort: LibraryUiModel;
  };
  actions: {
    layoutPort: LayoutModel;
    workspacePort: WorkspaceModel;
    fileActionsPort: FileActionsModel;
    noteLinksPort: NoteLinksModel;
  };
  documents: {
    documentTabsPort: DocumentTabsModel;
    documentSavePort: DocumentSaveModel;
    workspaceDerivedPort: WorkspaceDerivedModel;
  };
};
export function EditorSurface({ routes, session, actions, documents }: Props) {
  const { navigationPort } = routes;
  const { draftStatePort, knowledgeStatePort, tabStatePort, workspaceStatePort, libraryUiPort } = session;
  const { layoutPort, workspacePort, fileActionsPort, noteLinksPort } = actions;
  const { documentTabsPort, documentSavePort, workspaceDerivedPort } = documents;
  const { fromSelection, beginShare, open } = navigationPort;
  const { draft, busy, saveState, saveError, setMessage, view, busyRef, draftRef } = draftStatePort;
  const { changed, inConflict, canvasActive } = layoutPort;
  const { shortcuts } = knowledgeStatePort;
  const { toggleFavorite, acceptNote } = documentTabsPort;
  const { mode, setMode } = tabStatePort;
  const { showVersions } = workspacePort;
  const { run, save, auto, updateDraft, panes } = documentSavePort;
  const { showCreate, addAttachments } = fileActionsPort;
  const { workspace, workspaceRef } = workspaceStatePort;
  const { cardFocus } = libraryUiPort;
  const { notes, displayText, resolveWiki } = workspaceDerivedPort;
  const { followWiki, followLink } = noteLinksPort;
  if (!draft) return null;
  return (
    <>
      <NoteHeader
        fromSelection={fromSelection}
        share={beginShare}
        path={draft.path}
        busy={busy}
        dirty={changed}
        blocked={inConflict}
        favorite={shortcuts.favorites.includes(draft.path)}
        star={() => toggleFavorite(draft.path)}
        mode={mode}
        change={setMode}
        history={() => showVersions()}
        save={() =>
          void run(async () => {
            await save(false, false, true);
          })
        }
      />
      {!inConflict && changed && (draft.manualOnly || saveState === 'error') && (
        <aside className="draft-banner" aria-label="待处理修改">
          <span>
            {saveState === 'error'
              ? '保存失败 · ' + saveError
              : (draft.recovered ? '草稿' : '历史版本') + '已载入，确认保存后才会写入原文件。'}
          </span>
          {saveState === 'error' && (
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await save(false, false, true);
                })
              }
            >
              重试保存
            </button>
          )}
          <button className="button" disabled={busy} onClick={() => showCreate('copy')}>
            <Copy size={14} />
            另存副本
          </button>
          <button
            className="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (!window.confirm('放弃当前未保存内容和对应的本地草稿，重新读取磁盘版本？')) return;
                const latest = await hostPlatform.vault.read(draft.path);
                if (!latest) throw Error('找不到原文件，编辑内容已保留，请另存副本。');
                auto.forget(String(draft.editorKey));
                acceptNote(draft.path, latest);
              })
            }
          >
            重读磁盘
          </button>
        </aside>
      )}
      {inConflict && (
        <div className="banner conflict" role="alert">
          <div>
            <strong>{draft.conflict ? '磁盘上的笔记已修改' : '磁盘上的笔记已移动或删除'}</strong>
            <p>编辑中的内容仍在。可以先另存副本，再查看磁盘版本。</p>
          </div>
          <div className="banner-actions">
            {draft.conflict && workspace && (
              <ConflictCompare key={draft.editorKey} file={draft.path} text={draft.text} root={workspace.root} />
            )}
            <button className="button" disabled={busy} onClick={() => showCreate('copy')}>
              <Copy size={15} />
              另存副本
            </button>
            {draft.conflict && (
              <button
                className="button"
                disabled={busy}
                onClick={() => {
                  if (!changed || window.confirm('放弃编辑器中的未保存内容，读取磁盘版本？')) {
                    auto.forget(String(draft.editorKey));
                    acceptNote(draft.path, draft.conflict!);
                    setMessage('');
                  }
                }}
              >
                读取磁盘版本
              </button>
            )}
          </div>
        </div>
      )}
      {!canvasActive && mode !== '阅读' && (
        <EditorToolbar
          disabled={busy}
          act={(action) => {
            if (view.current && !busyRef.current) setMessage(format(view.current, action) ?? '');
          }}
        />
      )}
      {canvasActive ? (
        <Suspense fallback={<p className="base-notice">正在加载白板…</p>}>
          <CanvasView
            focusId={cardFocus?.path === draft.path ? cardFocus.id : undefined}
            key={draft.editorKey}
            text={draft.text}
            notes={notes}
            disabled={busy}
            change={(text) => {
              if (draftRef.current?.editorKey === draft.editorKey) updateDraft({ ...draftRef.current, text });
            }}
            openFile={(path, subpath) => {
              if (notes.some((note) => note.path === path)) {
                if (subpath?.startsWith('#') && /\.md$/iu.test(path)) {
                  const sourceRoot = workspaceRef.current?.root;
                  void hostPlatform.vault
                    .read(path)
                    .then(async (note) => {
                      if (!note) throw new Error('该笔记已移动或删除。');
                      const target = decodeURIComponent(subpath.slice(1));
                      let line: number | undefined;
                      if (target.startsWith('^')) {
                        const blockId = target.slice(1);
                        const blockLine = note.text
                          .split(/\r?\n/u)
                          .findIndex((value) => /(?:^|\s)\^([^\s]+)\s*$/u.exec(value)?.[1] === blockId);
                        if (blockLine >= 0) line = blockLine + 1;
                      } else {
                        const { outline } = await import('./markdown.ts');
                        const heading = outline(note.text).find(
                          (item) =>
                            item.id.toLocaleLowerCase() === target.toLocaleLowerCase() ||
                            item.text.toLocaleLowerCase() === target.toLocaleLowerCase(),
                        );
                        line = heading?.line;
                      }
                      if (sourceRoot === workspaceRef.current?.root) return open(path, line, note.revision);
                    })
                    .catch((error) => setMessage(describe(error)));
                } else void open(path);
              } else if (attachmentType(path)) {
                void open(path);
              }
            }}
            openLink={(url) => {
              if (/^https?:\/\//iu.test(url))
                void hostPlatform.shell.openLink(url).catch((error) => setMessage(describe(error)));
            }}
            loadImage={(path) =>
              hostPlatform.attachments.image('root.md', path.split('/').map(encodeURIComponent).join('/'))
            }
          />
        </Suspense>
      ) : (
        <div className={'document ' + (mode === '分栏' ? 'split' : '')}>
          <Editor
            jump={
              !busy && workspace && !panes.focusId
                ? panes.jump.forEditor(workspace.root, '', String(draft.editorKey), draft.path)
                : undefined
            }
            tableKey={JSON.stringify([workspace?.root, draft.path])}
            key={draft.editorKey}
            initial={draft.text}
            resume={draft.resume}
            selection={draft.selection}
            hidden={mode === '阅读'}
            live={mode === '即时预览'}
            choices={notes}
            onAttachments={addAttachments}
            loadImage={(href) => hostPlatform.attachments.image(draft.path, href)}
            openLink={(kind, target) => {
              if (kind === 'wiki') followWiki(target);
              else if (/^https?:\/\//i.test(target))
                void hostPlatform.shell.openLink(target).catch((error) => setMessage(describe(error)));
              else followLink(target);
            }}
            onReady={(instance, owner) => {
              if (!instance) {
                if (view.current === owner) view.current = null;
                return;
              }
              if (draftRef.current?.editorKey !== draft.editorKey) return;
              view.current = instance;
              if (busyRef.current) lockEditor(instance, true);
            }}
            onChange={(text) => {
              const current = draftRef.current;
              if (
                current?.editorKey === draft.editorKey &&
                current.path === draft.path &&
                workspaceRef.current?.root === workspace?.root &&
                current.text !== text
              )
                updateDraft({ ...current, text });
            }}
          />
          {(mode === '分栏' || mode === '阅读') && (
            <div className="preview">
              <Suspense fallback={<p className="side-empty">正在加载预览…</p>}>
                <Preview
                  desktop={desktop}
                  root={workspace?.root}
                  note={draft.path}
                  text={displayText}
                  openNote={followLink}
                  openWiki={followWiki}
                  resolveWiki={resolveWiki}
                />
              </Suspense>
            </div>
          )}
        </div>
      )}
    </>
  );
}
