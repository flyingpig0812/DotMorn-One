import { useTranslation } from 'react-i18next';
import { platform as hostPlatform } from '../../platform/index.ts';
import { UpdateDialog } from '../features/update/UpdateDialog.tsx';
import { WorkbenchBar } from '../features/workspace/Workbench.tsx';
import { WorkspaceNavigation } from '../features/workspace/WorkspaceNavigation.tsx';
import { describe } from '../../shared/errors.ts';
import { type WorkbenchProps } from '../features/workspace/workbenchModel.ts';
import { AppSidebar } from './AppSidebar.tsx';
import { AppInspector } from './AppInspector.tsx';
import { AppDialogs } from './AppDialogs.tsx';

import { useWorkbench } from './useWorkbench.ts';
import { WorkArea } from './WorkArea.tsx';
import { AppStatus } from './AppStatus.tsx';
export function AppShell(props: WorkbenchProps) {
  // Re-render the workbench in place, preserving tabs, selections and undo stacks.
  useTranslation();
  const workbench = useWorkbench(props);
  const { session, documents, actions, routes } = workbench;
  const {
    sidebarStyle,
    sidebar,
    inspector,
    compactRail,
    taskMode,
    inConflict,
    changed,
    libraryTools,
    togglePanel,
  } = actions.layoutPort;
  const { setNetworkPage, configure, setToolbarPage, railPreview, settings } = session.libraryUiPort;
  const { busy, onlyManual } = session.draftStatePort;
  const { run, sync, editingDocuments, save, auto, panes } = documents.documentSavePort;
  const { rememberWorkspace } = actions.workspacePort;
  const { themeWriter, followSystem, theme } = session.appearanceStatePort;
  const { active, tabs, setSplitTabs, override, setRailCollapsed } = session.tabStatePort;
  const { putInPane, showCreate } = actions.fileActionsPort;
  const { activateTab, beginShare, utility } = routes.navigationPort;
  const { closeTab, tabHistory } = routes.tabHistoryPort;
  const { addTab, applyTabs } = documents.documentTabsPort;
  const { activeTab } = actions.notificationsPort;
  const { workspace, index } = session.workspaceStatePort;
  const { setTaskToolsHost } = session.taskStatePort;
  const { selectTheme } = actions.appearancePort;
  const { returnToNotes } = actions.inboxActionsPort;
  const { openTasks } = routes.taskNavigationPort;
  const { openGraph, daily, openProperties, openBrokenLinks } = actions.noteToolsPort;
  const { notes } = documents.workspaceDerivedPort;
  const { graph } = session.knowledgeStatePort;
  return (
    <div
      style={sidebarStyle}
      className={
        'app' +
        (sidebar ? '' : ' hide-left') +
        (inspector ? '' : ' hide-right') +
        (compactRail ? ' rail-collapsed' : '') +
        (taskMode ? ' task-mode' : '')
      }
    >
      <UpdateDialog
        network={() => {
          setNetworkPage(true);
          configure(true);
        }}
        busy={busy}
        install={async () => {
          let failure = '当前正在处理其他任务，请稍后重试';
          await run(async () => {
            failure = '未能保存所有内容，请检查冲突、输入法及草稿';
            if (
              sync.state.hasConflict ||
              editingDocuments().some((d) => d.conflict || d.recovered || d.manualOnly)
            )
              return;
            if (!(await save(true, false, false))) return;
            await auto.settled();
            failure = '请先处理同步任务或工作区保存问题';
            if (!(await sync.beforeExit.current()) || !(await rememberWorkspace())) return;
            if (editingDocuments().some((d) => d.dirty || d.conflict)) return;
            await themeWriter.flush();
            failure = '无法安装，请检查后台任务和待恢复草稿';
            try {
              await hostPlatform.updates.updateCommand('install');
              failure = '';
            } catch (e) {
              failure = describe(e);
            }
          });
          if (failure) throw Error(failure);
        }}
      />
      <WorkbenchBar
        conflicts={new Set(inConflict ? [active] : [])}
        paths={[
          ...tabs.flatMap((t) => ('path' in t ? [t.path] : [])),
          ...panes.layout.groups.flatMap((g) => g.pages.map((p) => p.path)),
        ]}
        tabHost={setSplitTabs}
        reverse={panes.layout.reverse}
        ratio={panes.layout.ratio}
        tabs={tabs}
        active={active}
        dirty={changed}
        busy={busy}
        panels={{ left: sidebar, right: inspector }}
        libraryTools={libraryTools}
        collapsed={compactRail}
        toggleRail={() => {
          override((old) => ({ ...old, rail: true }));
          setRailCollapsed(!compactRail);
        }}
        toggle={togglePanel}
        pane={putInPane}
        activate={(t) => {
          panes.focus();
          activateTab(t);
        }}
        close={closeTab}
        add={addTab}
        reorder={(list) => applyTabs(list, active)}
        tabHistory={tabHistory}
      />
      <div className="layout workbench">
        <WorkspaceNavigation
          active={activeTab}
          disabled={!workspace || busy}
          sidebar={sidebar}
          toggleSidebar={() => togglePanel('left')}
          libraryTools={libraryTools}
          taskTools={setTaskToolsHost}
          activeTaskCount={(onlyManual ? index?.inboxTaskCount : index?.activeTaskCount) ?? 0}
          theme={followSystem ? 'system' : theme}
          settings={() => configure(true)}
          preview={settings ? railPreview : undefined}
          customize={() => { setToolbarPage(true); configure(true); }}
          notify={session.draftStatePort.setMessage}
          selectTheme={selectTheme}
          notes={returnToNotes}
          tasks={() => openTasks()}
          create={() => showCreate('new')}
          graph={openGraph}
          canvas={() => showCreate('canvas')}
          database={() => showCreate('base')}
          today={daily}
          properties={openProperties}
          share={beginShare}
          review={() => utility('review')}
          assets={() => utility('assets')}
          brokenLinks={openBrokenLinks}
        />
        <AppSidebar actions={actions} session={session} routes={routes} documents={documents} />

        <WorkArea {...workbench} />

        <AppInspector actions={actions} session={session} documents={documents} routes={routes} />
      </div>
      <AppStatus {...workbench} />
      <AppDialogs session={session} routes={routes} actions={actions} documents={documents} />
    </div>
  );
}
