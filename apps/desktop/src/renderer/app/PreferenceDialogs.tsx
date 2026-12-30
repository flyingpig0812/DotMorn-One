import { tr, uiMessage } from '../../i18n/index.ts';
import { platform as hostPlatform } from '../../platform/index.ts';
import { Settings } from '../features/settings/Settings.tsx';
import { loadFeature as lazy } from '../lib/lazy-load.ts';
import { Suspense } from 'react';
import type { Workbench } from './useWorkbench.ts';
const Sessions = lazy(() => import('../features/workspace/Sessions.tsx').then((m) => ({ default: m.Sessions })));
const GitPanel = lazy(() =>
  import('../features/sync/GitPanel.tsx').then((module) => ({ default: module.GitPanel })),
);
export function PreferenceDialogs({
  session,
  actions,
  documents,
}: Pick<Workbench, 'session' | 'actions' | 'documents'>) {
  const {
    knowledgeStatePort,
    workspaceStatePort,
    libraryUiPort,
    gitStatePort,
    draftStatePort,
    tabStatePort,
    appearanceStatePort,
  } = session;
  const { layoutPort, gitActionsPort, fileActionsPort, draftRecoveryPort, workspacePort } = actions;
  const { documentSavePort } = documents;
  const { shortcutsRef } = knowledgeStatePort;
  const { workspace } = workspaceStatePort;
  const { configure, historyOpen, historyVisible, settings, networkPage, indexPage, syncPage, startSyncPage } =
    libraryUiPort;
  const { gitHistory, gitDiff, setGitDiff, gitConflict, gitState, gitNotice } = gitStatePort;
  const { busy, closePrompt, message, setMessage, review, recovery, saveOptions, setSaveOptions, setClosePrompt } =
    draftStatePort;
  const { inConflict } = layoutPort;
  const { refreshGit, gitAction, openGitConflict } = gitActionsPort;
  const { saveBeforeFileChange } = fileActionsPort;
  const { run, panes, sync, auto, editingDocuments, save } = documentSavePort;
  const { manageDrafts } = draftRecoveryPort;
  const { chooseVault, restoreWorkspace, allowCloseWithLayout } = workspacePort;
  const { tabsRef, layoutRef } = tabStatePort;
  const { themeWriter, theme, setTheme } = appearanceStatePort;
  return (
    <>
      {settings && (
        <Settings
          saveTheme={themeWriter.save}
          initialNetwork={networkPage}
          initialIndex={indexPage}
          initialToolbar={libraryUiPort.toolbarPage}
          previewRail={libraryUiPort.previewRail}
          sync={sync}
          startPage={syncPage}
          refreshGit={refreshGit}
          git={
            <Suspense fallback={<p>{tr('common.loadingGitPanel')}</p>}>
              <GitPanel
                root={workspace?.root ?? ''}
                clone={(url) => chooseVault(undefined, url)}
                busy={busy || sync.state.busy}
                state={gitState}
                notice={gitNotice}
                refresh={refreshGit}
                act={gitAction}
                showDiff={(path) =>
                  void run(async () => {
                    setGitDiff({ path, text: await hostPlatform.sync.gitDiff(path) });
                  })
                }
                openConflict={openGitConflict}
              />
            </Suspense>
          }
          dirty={busy || auto.pending || editingDocuments().some((d) => d.dirty || d.conflict)}
          hidden={historyOpen || review || !!gitConflict || !!gitHistory || !!gitDiff}
          saveOptions={saveOptions}
          commitSaveOptions={setSaveOptions}
          layouts={(cancel) =>
            workspace && (
              <Suspense fallback={null}>
                <Sessions
                  key={workspace.root}
                  root={workspace.root}
                  session={{ ...tabsRef.current, ...layoutRef.current, ...shortcutsRef.current }}
                  panes={panes.snapshot()}
                  load={(item) => {
                    cancel();
                    void run(async () => {
                      if (!(await saveBeforeFileChange())) return;
                      const next = await hostPlatform.workspace.layout(workspace.root, {
                        ...item.session,
                        ...shortcutsRef.current,
                      });
                      const wanted = [
                        ...item.session.tabs.flatMap((t) => ('path' in t ? [t.path] : [])),
                        ...item.panes.groups.flatMap((g) => g.paths),
                      ];
                      await restoreWorkspace(next, item.panes);
                      const missing = wanted.filter(
                        (p) => !panes.owner(p) && !tabsRef.current.tabs.some((t) => 'path' in t && t.path === p),
                      );
                      if (missing.length) setMessage(tr('common.filesMissingFromTheLayout') + ' ' + missing.join(tr('common.listSeparator')));
                    });
                  }}
                />
              </Suspense>
            )
          }
          manage={manageDrafts}
          draftCount={recovery.items.length}
          backups={async () => {
            let ok = false;
            await run(async () => {
              ok = await saveBeforeFileChange();
              if (ok) historyVisible(true);
            });
            return ok;
          }}
          root={workspace?.root ?? ''}
          theme={theme}
          done={(value) => {
            if (value) setTheme(value);
            configure(false);
            startSyncPage(undefined);
          }}
        />
      )}
      {closePrompt && (
        <div className="modal-layer">
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="close-title">
            <h2 id="close-title">{tr('common.unsavedChanges')}</h2>
            <p>{tr('common.saveYourNotesBeforeClosingOrContinue')}</p>
            {message && (
              <p className="modal-error" role="alert">
                {uiMessage(message)}
              </p>
            )}
            <div className="modal-actions">
              <button
                className="button"
                disabled={busy}
                onClick={() => {
                  void run(() => allowCloseWithLayout(true));
                }}
              >
                {tr('common.discardAndClose')}
              </button>
              <button className="button" autoFocus disabled={busy} onClick={() => setClosePrompt(false)}>
                {tr('common.keepEditing')}
              </button>
              <button
                className="button primary"
                disabled={busy || inConflict}
                onClick={() => {
                  void run(async () => {
                    if (await save(true, false, true)) await allowCloseWithLayout();
                  });
                }}
              >
                {tr('common.saveAndClose')}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
