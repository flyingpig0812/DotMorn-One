import { tr } from '../../i18n/index.ts';
import { platform as hostPlatform } from '../../platform/index.ts';
import { loadFeature as lazy } from '../lib/lazy-load.ts';
import { Suspense } from 'react';
import { X } from 'lucide-react';
import { noteTitle as titleFor } from '../../shared/format.ts';
import type { Workbench } from './useWorkbench.ts';
const BackupPanel = lazy(() =>
  import('../features/recovery/BackupPanel.tsx').then((m) => ({ default: m.BackupPanel })),
);
const Recent = lazy(() => import('../features/workspace/LibraryExtras.tsx').then((m) => ({ default: m.Recent })));
const Templates = lazy(() =>
  import('../features/workspace/LibraryExtras.tsx').then((m) => ({ default: m.Templates })),
);
const DraftRecovery = lazy(() =>
  import('../features/recovery/DraftRecovery.tsx').then((m) => ({ default: m.DraftRecovery })),
);
export function LibraryDialogs({
  session,
  routes,
  actions,
  documents,
}: Pick<Workbench, 'session' | 'routes' | 'actions' | 'documents'>) {
  const { workspaceStatePort, libraryUiPort, draftStatePort, tabStatePort } = session;
  const { navigationPort } = routes;
  const { gitActionsPort, fileActionsPort, draftRecoveryPort, workspacePort } = actions;
  const { workspaceDerivedPort, documentSavePort, documentTabsPort } = documents;
  const { workspace } = workspaceStatePort;
  const {
    name,
    template,
    recentAt,
    setIndexPage,
    configure,
    recentMenu,
    tpl,
    libraryTemplates,
    origin,
    sourceView,
    historyOpen,
    versionFile,
    historyVisible,
    versionFor,
    settings,
  } = libraryUiPort;
  const { open } = navigationPort;
  const { busy, view, draftRef, editorKey, review, recovery, showRecovery, deferRecovery } = draftStatePort;
  const { showGitHistory } = gitActionsPort;
  const { templates, notes } = workspaceDerivedPort;
  const { showCreate, saveBeforeFileChange } = fileActionsPort;
  const { run, focusedNote, panes, sync, updateDraft } = documentSavePort;
  const { refreshFiles, applyRecovery, refreshDrafts } = draftRecoveryPort;
  const { updateEntries, acceptNote, setDocument } = documentTabsPort;
  const { closeLibrary, chooseVault } = workspacePort;
  const { setMode } = tabStatePort;
  return (
    <>
      <Suspense fallback={null}>
        {recentAt && (
          <Recent
            {...recentAt}
            current={workspace}
            close={closeLibrary}
            settings={() => {
              setIndexPage(true);
              configure(true);
            }}
            create={(name) => chooseVault(undefined, undefined, { name, sample: false })}
            choose={chooseVault}
            dismiss={() => recentMenu(undefined)}
          />
        )}
        {workspace && tpl && (
          <Templates
            root={workspace.root}
            list={templates}
            title={focusedNote && /\.md$/i.test(focusedNote.path) ? titleFor(focusedNote.path) : undefined}
            close={() => libraryTemplates(false)}
            open={(path) => {
              libraryTemplates(false);
              void open(path);
            }}
            create={() => {
              libraryTemplates(false);
              void run(async () => {
                if (!workspace.entries.some((e) => e.children && e.path.toLowerCase() === 'templates'))
                  await hostPlatform.vault.createFolder(workspace.root, '', 'Templates');
                updateEntries(await hostPlatform.vault.list());
                setTimeout(() => showCreate('new', 'Templates'), 0);
              });
            }}
            insert={(text) => {
              const editor = panes.active ? panes.editors.current.get(panes.focusId) : view.current;
              libraryTemplates(false);
              if (editor && !editor.state.readOnly) {
                editor.dispatch(editor.state.replaceSelection(text));
                editor.focus();
              }
            }}
          />
        )}
      </Suspense>
      {origin && (
        <div className="modal-layer">
          <section
            className="modal prefs"
            role="dialog"
            aria-label={tr('common.taskSource')}
            aria-modal="true"
            onKeyDown={(e) => {
              if (e.key === 'Escape') sourceView(null);
            }}
          >
            <header>
              <strong>{tr('common.taskSourceReadOnly')}</strong>
              <button className="icon-button" autoFocus onClick={() => sourceView(null)}>
                <X size={16} />
              </button>
            </header>
            <small>
              {origin.task.path} {tr('common.line')} {origin.task.line} {tr('common.line2')}
            </small>
            <pre className="template-preview">
              {origin.text.split(/\r\n?|\n/).map((line, i) =>
                i + 1 === origin.task.line ? (
                  <mark
                    key={i}
                    ref={(el) => {
                      el?.scrollIntoView({ block: 'center' });
                    }}
                  >
                    {line + '\n'}
                  </mark>
                ) : (
                  line + '\n'
                ),
              )}
            </pre>
          </section>
        </div>
      )}
      {historyOpen && workspace && (
        <Suspense fallback={null}>
          <BackupPanel
            root={workspace.root}
            filterPath={versionFile}
            git={
              versionFile && sync.state.config.provider === 'git'
                ? () => {
                    historyVisible(false);
                    showGitHistory(versionFile);
                    versionFor('');
                  }
                : undefined
            }
            close={() => {
              historyVisible(false);
              versionFor('');
            }}
            refresh={async () => {
              await refreshFiles(workspace.root);
              await panes.refresh();
              const old = draftRef.current;
              if (old) {
                const n = await hostPlatform.vault.read(old.path);
                if (n && old.text === old.baseline.text && old.baseline.revision !== n.revision)
                  acceptNote(old.path, n);
              }
            }}
            draft={async (path, text) => {
              if (panes.owner(path)) throw Error('请先把该文件移回主编辑组。');
              if (!(await saveBeforeFileChange())) throw Error('请先处理当前草稿。');
              const disk = await hostPlatform.vault.read(path);
              if (!disk || !notes.some((n) => n.path === path)) throw Error('请恢复为副本后编辑。');
              setDocument(path, disk);
              updateDraft({
                ...draftRef.current!,
                text,
                manualOnly: true,
                resume: undefined,
                editorKey: ++editorKey.current,
              });
              setMode('即时预览');
            }}
          />
        </Suspense>
      )}
      {review && workspace && (
        <Suspense fallback={null}>
          <DraftRecovery
            root={workspace.root}
            data={recovery}
            busy={busy}
            apply={applyRecovery}
            refresh={() => refreshDrafts(workspace.root)}
            close={() => {
              showRecovery(false);
              deferRecovery(true);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
