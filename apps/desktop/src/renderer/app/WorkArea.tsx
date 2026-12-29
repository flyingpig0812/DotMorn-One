import { tr } from '../../i18n/index.ts';
import { platform as hostPlatform } from '../../platform/index.ts';
import { PaneLayout } from '../features/tabs/Panes.tsx';
import { loadFeature as lazy } from '../lib/lazy-load.ts';
import { Suspense } from 'react';
import { describe } from '../../shared/errors.ts';
import { WorkspaceNotices } from './WorkspaceNotices.tsx';
import { EditorSurface } from '../features/editor/EditorSurface.tsx';
import { WelcomeActions } from './WelcomeActions.tsx';
import type { Workbench } from './useWorkbench.ts';

const Share = lazy(() => import('../features/editor/Share.tsx'));
const Review = lazy(() => import('../features/search/Review.tsx'));
const Assets = lazy(() => import('../features/attachments/Assets.tsx'));
const AttachmentViewer = lazy(() => import('../features/attachments/AttachmentViewer.tsx'));
const PdfView = lazy(() => import('../features/attachments/PdfView.tsx'));
const GraphView = lazy(() =>
  import('../features/graph/GraphView.tsx').then((module) => ({ default: module.GraphView })),
);
const TaskCenter = lazy(() =>
  import('../features/tasks/TaskCenter.tsx').then((module) => ({ default: module.TaskCenter })),
);
const PropertiesView = lazy(() =>
  import('../features/bases/PropertiesView.tsx').then((module) => ({ default: module.PropertiesView })),
);
const BaseView = lazy(() =>
  import('../features/bases/BaseView.tsx').then((module) => ({ default: module.BaseView })),
);
const BrokenLinksPanel = lazy(() =>
  import('../features/knowledge/BrokenLinksPanel.tsx').then((module) => ({ default: module.BrokenLinksPanel })),
);
export function WorkArea({ session, documents, actions, routes }: Workbench) {
  const { taskMode } = actions.layoutPort;
  const { shareSource, sourceView, taskSeed, seed } = session.libraryUiPort;
  const { busy, draft } = session.draftStatePort;
  const { run, save, panes } = documents.documentSavePort;
  const { showVersions } = actions.workspacePort;
  const { splitTabs } = session.tabStatePort;
  const { mergePages, addAttachments } = actions.fileActionsPort;
  const { open, available, openResource } = routes.navigationPort;
  const { tabHistory, closePane } = routes.tabHistoryPort;
  const { toggleFavorite } = documents.documentTabsPort;
  const { activeTab, currentTaskReminder } = actions.notificationsPort;
  const { workspace, index, workspaceRef } = session.workspaceStatePort;
  const {
    taskFilters,
    taskToolsHost,
    taskSidebarHost,
    taskStatsHost,
    taskPosition,
    quickAddRequested,
    setQuickAddRequested,
  } = session.taskStatePort;
  const {
    updateTask,
    createInboxTask,
    editInboxTask,
    deleteInboxTask,
    moveInboxTask,
    clearInboxCompleted,
    saveTaskReminder,
  } = actions.inboxActionsPort;
  const { changeTaskView } = routes.taskNavigationPort;
  const { openBrokenLinks, saveProperty } = actions.noteToolsPort;
  const { notes } = documents.workspaceDerivedPort;
  const { shortcuts, graph } = session.knowledgeStatePort;
  const { followWiki, followLink } = actions.noteLinksPort;
  const { refreshFiles } = actions.draftRecoveryPort;
  const { refreshIndex } = documents.indexRefreshPort;
  return (
    <PaneLayout
      panes={panes}
      tabHost={splitTabs}
      notes={notes}
      main={draft?.path}
      mainText={draft?.text}
      busy={busy}
      run={run}
      open={open}
      closePage={closePane}
      tabHistory={tabHistory}
      star={toggleFavorite}
      favorites={shortcuts.favorites}
      history={showVersions}
      followWiki={followWiki}
      followLink={followLink}
      join={mergePages}
      index={index}
      hidden={taskMode}
      attachments={addAttachments}
      refresh={async () => {
        if (workspace) await refreshFiles(workspace.root);
      }}
    >
      <main className="work">
        <WorkspaceNotices session={session} actions={actions} routes={routes} documents={documents} />
        {activeTab.kind === 'attachment' && workspace ? (
          <Suspense fallback={<p>{tr('common.readingAttachment')}</p>}>
            <AttachmentViewer key={workspace.root + activeTab.path} root={workspace.root} path={activeTab.path} />
          </Suspense>
        ) : activeTab.kind === 'pdf' && workspace ? (
          <Suspense fallback={<p>{tr('common.openingPdf')}</p>}>
            <PdfView key={activeTab.path} root={workspace.root} path={activeTab.path} />
          </Suspense>
        ) : activeTab.kind === 'share' && workspace ? (
          <Suspense fallback={null}>
            <Share
              key={workspace.root}
              files={[...available]}
              source={shareSource}
              submit={async (r) => {
                const result = await hostPlatform.history.transfer(workspace.root, r);
                if (r.format === 'import' && result.ok?.length && workspaceRef.current?.root === workspace.root)
                  await refreshFiles(workspace.root);
                return result;
              }}
            />
          </Suspense>
        ) : activeTab.kind === 'review' && workspace ? (
          <Suspense fallback={null}>
            <Review
              key={workspace.root}
              root={workspace.root}
              open={openResource}
              links={openBrokenLinks}
              busy={busy}
              invoke={(request, done, fail) =>
                void run(async () => {
                  try {
                    const blocked = panes.current.current.groups.flatMap((g) => g.pages.map((p) => p.path));
                    const result = await hostPlatform.knowledge.batchReplace(workspace.root, request, blocked);
                    done(result);
                    if (request.kind === 'apply' || request.kind === 'undo') await refreshFiles(workspace.root);
                  } catch (e) {
                    fail(describe(e));
                  }
                })
              }
            />
          </Suspense>
        ) : activeTab.kind === 'assets' && workspace ? (
          <Suspense fallback={<p>{tr('common.readingAttachment')}</p>}>
            <Assets root={workspace.root} open={openResource} />
          </Suspense>
        ) : activeTab.kind === 'properties' && workspace ? (
          <Suspense fallback={<p className="base-notice">{tr('common.loadingNoteProperties')}</p>}>
            <PropertiesView
              key={workspace.root + ':properties'}
              root={workspace.root}
              index={index}
              busy={busy}
              open={open}
              save={(change) => saveProperty(change, workspace.root, activeTab.id)}
            />
          </Suspense>
        ) : activeTab.kind === 'base' && workspace ? (
          <Suspense fallback={<p className="base-notice">{tr('common.loadingBaseView')}</p>}>
            <BaseView
              key={workspace.root + ':' + activeTab.path}
              root={workspace.root}
              path={activeTab.path}
              index={index}
              busy={busy}
              open={open}
              save={(change) => saveProperty(change, workspace.root, activeTab.id)}
              onBatchSaved={async () => {
                await refreshIndex(workspace.root);
              }}
            />
          </Suspense>
        ) : activeTab.kind === 'broken-links' && workspace ? (
          <Suspense fallback={<p className="base-notice">{tr('common.checkingBrokenLinks')}</p>}>
            <BrokenLinksPanel
              key={workspace.root + ':broken-links'}
              root={workspace.root}
              busy={busy}
              openNote={async (target, line) => {
                await open(target, line);
              }}
              onFixed={async () => {
                await refreshFiles(workspace.root);
              }}
            />
          </Suspense>
        ) : activeTab.kind === 'tasks' && workspace ? (
          <Suspense fallback={<p className="base-notice">{tr('common.loadingTasks')}</p>}>
            <TaskCenter
              key={workspace.root}
              root={workspace.root}
              index={index}
              busy={busy}
              open={(task) => {
                if (task.inbox)
                  void run(async () => {
                    const data = await hostPlatform.vault.read(task.path);
                    if (!data || data.revision !== task.revision) throw Error('任务来源已变化，请刷新。');
                    sourceView({ task, text: data.text });
                  });
                else void open(task.path, task.line, task.revision);
              }}
              change={updateTask}
              create={createInboxTask}
              edit={editInboxTask}
              remove={deleteInboxTask}
              move={moveInboxTask}
              clearCompleted={clearInboxCompleted}
              reminderSettings={currentTaskReminder?.settings ?? null}
              saveReminderSettings={saveTaskReminder}
              view={taskFilters}
              changeView={changeTaskView}
              toolsHost={taskToolsHost}
              sidebarHost={taskSidebarHost}
              statsHost={taskStatsHost}
              position={taskPosition}
              quickAddRequested={quickAddRequested}
              initialTask={taskSeed}
              onQuickAddHandled={() => {
                setQuickAddRequested(0);
                seed(undefined);
              }}
              onImported={async () => {
                await refreshFiles(workspace.root);
              }}
            />
          </Suspense>
        ) : activeTab.kind === 'graph' ? (
          <Suspense fallback={<p className="base-notice">{tr('common.loadingGraph')}</p>}>
            <GraphView key={activeTab.focus ?? 'all'} data={graph} focus={activeTab.focus} open={open} />
          </Suspense>
        ) : draft ? (
          <>
            <EditorSurface routes={routes} session={session} actions={actions} documents={documents} />
          </>
        ) : (
          <section className="welcome">
            <WelcomeActions session={session} actions={actions} documents={documents} />
          </section>
        )}
      </main>
    </PaneLayout>
  );
}
