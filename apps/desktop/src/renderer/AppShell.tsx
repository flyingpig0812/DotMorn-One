import { platform as hostPlatform } from '../platform/index.ts';
import { UpdateBar,UpdateDialog } from './UpdateDialog.tsx';
import { Background } from './Background.tsx';
import { SyncStatus } from './use-vault-sync.tsx';
import { PaneLayout,pageStatus } from './Panes.tsx';
import { SaveStatus } from './SaveStatus.tsx';
import { loadFeature as lazy } from './lazy-load.ts';
import { Suspense } from 'react';
import { WorkbenchBar } from './Workbench.tsx';
import { WorkspaceNavigation } from './WorkspaceNavigation.tsx';
import { describe } from '../shared/errors.ts';
import { type workbenchModelProps } from './workbenchModel.tsx';
import { useWorkspaceState } from './useWorkspaceState.tsx';
import { useLibraryUi } from './useLibraryUi.tsx';
import { useKnowledgeState } from './useKnowledgeState.tsx';
import { useGitState } from './useGitState.tsx';
import { useTaskState } from './useTaskState.tsx';
import { useTabState } from './useTabState.tsx';
import { useAppearanceState } from './useAppearanceState.tsx';
import { useDraftState } from './useDraftState.tsx';
import { useIndexRefresh } from './useIndexRefresh.tsx';
import { useDocumentSave } from './useDocumentSave.tsx';
import { useDocumentTabs } from './useDocumentTabs.tsx';
import { useIndex } from './useIndex.tsx';
import { useWorkspaceDerived } from './useWorkspaceDerived.tsx';
import { useTaskNavigation } from './useTaskNavigation.tsx';
import { useNavigation } from './useNavigation.tsx';
import { useTabHistory } from './useTabHistory.tsx';
import { useInboxActions } from './useInboxActions.tsx';
import { useAppearance } from './useAppearance.tsx';
import { useGitActions } from './useGitActions.tsx';
import { useDraftRecovery } from './useDraftRecovery.tsx';
import { useWorkspace } from './useWorkspace.tsx';
import { useFileActions } from './useFileActions.tsx';
import { useNoteTools } from './useNoteTools.tsx';
import { useLifecycle } from './useLifecycle.tsx';
import { useAppShortcuts } from './useAppShortcuts.tsx';
import { useNotifications } from './useNotifications.tsx';
import { useNoteLinks } from './useNoteLinks.tsx';
import { useLayout } from './useLayout.tsx';
import { AppSidebar } from './AppSidebar.tsx';
import { WorkspaceNotices } from './WorkspaceNotices.tsx';
import { EditorSurface } from './EditorSurface.tsx';
import { WelcomeActions } from './WelcomeActions.tsx';
import { AppInspector } from './AppInspector.tsx';
import { AppDialogs } from './AppDialogs.tsx';

const Share=lazy(()=>import('./Share.tsx'));
const Review=lazy(()=>import("./Review.tsx"));
const Assets=lazy(()=>import('./Assets.tsx'));
const AttachmentViewer=lazy(()=>import('./AttachmentViewer.tsx'));
const PdfView=lazy(()=>import('./PdfView.tsx'));
const GraphView = lazy(() => import('./Diagrams.tsx').then((module) => ({ default: module.GraphView })));
const TaskCenter = lazy(() => import('./TaskCenter.tsx').then((module) => ({ default: module.TaskCenter })));
const PropertiesView = lazy(() => import('./PropertiesView.tsx').then((module) => ({ default: module.PropertiesView })));
const BaseView = lazy(() => import('./BaseView.tsx').then((module) => ({ default: module.BaseView })));
const BrokenLinksPanel = lazy(() => import('./BrokenLinksPanel.tsx').then((module) => ({ default: module.BrokenLinksPanel })));
export function AppShell(props:workbenchModelProps) {
const workspaceStatePort=useWorkspaceState();
const libraryUiPort=useLibraryUi();
const knowledgeStatePort=useKnowledgeState();
const gitStatePort=useGitState();
const taskStatePort=useTaskState();
const tabStatePort=useTabState(taskStatePort);
const appearanceStatePort=useAppearanceState(props);
const draftStatePort=useDraftState(workspaceStatePort);
const session={workspaceStatePort,libraryUiPort,knowledgeStatePort,gitStatePort,taskStatePort,tabStatePort,appearanceStatePort,draftStatePort};
const indexRefreshPort=useIndexRefresh(session);
const documentSavePort=useDocumentSave(session,indexRefreshPort);
const documentTabsPort=useDocumentTabs(session,documentSavePort);
const indexPort=useIndex(session,documentSavePort,documentTabsPort,indexRefreshPort);
const workspaceDerivedPort=useWorkspaceDerived(session,documentSavePort);
const documents={indexRefreshPort,documentSavePort,documentTabsPort,indexPort,workspaceDerivedPort};
const taskNavigationPort=useTaskNavigation(session,documents);
const navigationPort=useNavigation(documents,session,taskNavigationPort);
const tabHistoryPort=useTabHistory(session,documents,navigationPort);
const routes={taskNavigationPort,navigationPort,tabHistoryPort};
const inboxActionsPort=useInboxActions(session,routes,documents);
const appearancePort=useAppearance(session);
const gitActionsPort=useGitActions(documents,session);
const draftRecoveryPort=useDraftRecovery(session,documents);
const workspacePort=useWorkspace(session,routes,documents,draftRecoveryPort);
const fileActionsPort=useFileActions(documents,session,draftRecoveryPort,routes);
const noteToolsPort=useNoteTools(documents,session,fileActionsPort);
useLifecycle(session,workspacePort,documents);
useAppShortcuts(documents,session,routes,fileActionsPort);
const notificationsPort=useNotifications(session,routes,documents);
const noteLinksPort=useNoteLinks(session,routes,documents);
const layoutPort=useLayout(session,documents,routes,notificationsPort,fileActionsPort,noteToolsPort);
const actions={inboxActionsPort,appearancePort,gitActionsPort,draftRecoveryPort,workspacePort,fileActionsPort,noteToolsPort,notificationsPort,noteLinksPort,layoutPort};
const {sidebarStyle,sidebar,inspector,compactRail,taskMode,inConflict,changed,libraryTools,togglePanel,focusedKey,status,wordCount}=layoutPort;
const {setNetworkPage,configure,shareSource,sourceView,taskSeed,seed}=libraryUiPort;
const {busy,onlyManual,draft,saveError,saveState}=draftStatePort;
const {run,sync,editingDocuments,save,auto,panes,focusedNote,independent}=documentSavePort;
const {rememberWorkspace,showVersions}=workspacePort;
const {themeWriter,followSystem,theme}=appearanceStatePort;
const {active,tabs,setSplitTabs,override,setRailCollapsed,splitTabs}=tabStatePort;
const {putInPane,showCreate,mergePages,addAttachments}=fileActionsPort;
const {activateTab,beginShare,utility,open,available,openResource}=navigationPort;
const {closeTab,tabHistory,closePane}=tabHistoryPort;
const {addTab,applyTabs,toggleFavorite}=documentTabsPort;
const {activeTab,currentTaskReminder}=notificationsPort;
const {workspace,index,workspaceRef}=workspaceStatePort;
const {setTaskToolsHost,taskFilters,taskToolsHost,taskSidebarHost,taskStatsHost,taskPosition,quickAddRequested,setQuickAddRequested,setTaskStatsHost}=taskStatePort;
const {selectTheme}=appearancePort;
const {returnToNotes,updateTask,createInboxTask,editInboxTask,deleteInboxTask,moveInboxTask,clearInboxCompleted,saveTaskReminder}=inboxActionsPort;
const {openTasks,changeTaskView}=taskNavigationPort;
const {openGraph,daily,openProperties,openBrokenLinks,saveProperty}=noteToolsPort;
const {notes,statsText,reportText}=workspaceDerivedPort;
const {shortcuts,graph}=knowledgeStatePort;
const {followWiki,followLink}=noteLinksPort;
const {refreshFiles}=draftRecoveryPort;
const {refreshIndex}=indexRefreshPort;
const {jobId}=indexPort;
  return <div style={sidebarStyle} className={'app' + (sidebar ? '' : ' hide-left') + (inspector ? '' : ' hide-right') +
    (compactRail ? ' rail-collapsed' : '') + (taskMode ? ' task-mode' : '')}>
    <UpdateDialog network={()=>{setNetworkPage(true);configure(true)}} busy={busy} install={async()=>{
      let failure='当前正在处理其他任务，请稍后重试';
      await run(async()=>{
        failure='未能保存所有内容，请检查冲突、输入法及草稿';
        if(sync.state.hasConflict||editingDocuments().some(d=>d.conflict||d.recovered||d.manualOnly))return;
        if(!await save(true,false,false))return;
        await auto.settled();
        failure='请先处理同步任务或工作区保存问题';
        if(!await sync.beforeExit.current()||!await rememberWorkspace())return;
        if(editingDocuments().some(d=>d.dirty||d.conflict))return;
        await themeWriter.flush();
        failure='无法安装，请检查后台任务和待恢复草稿';
        try{await hostPlatform.updates.updateCommand('install');failure=''}catch(e){failure=describe(e)}
      });
      if(failure)throw Error(failure);
    }}/>
    <WorkbenchBar conflicts={new Set(inConflict?[active]:[])}
      paths={[...tabs.flatMap(t=>'path' in t?[t.path]:[]),...panes.layout.groups.flatMap(g=>g.pages.map(p=>p.path))]} tabHost={setSplitTabs} reverse={panes.layout.reverse} ratio={panes.layout.ratio} tabs={tabs} active={active} dirty={changed} busy={busy} panels={{ left: sidebar, right: inspector }}
      libraryTools={libraryTools} collapsed={compactRail} toggleRail={()=>{override(old=>({...old,rail:true}));setRailCollapsed(!compactRail)}}
      toggle={togglePanel} pane={putInPane} activate={t=>{panes.focus();activateTab(t)}} close={closeTab} add={addTab} reorder={list=>applyTabs(list,active)} tabHistory={tabHistory} />
    <div className="layout workbench">
      <WorkspaceNavigation active={activeTab} disabled={!workspace || busy}
        sidebar={sidebar} toggleSidebar={() => togglePanel('left')} libraryTools={libraryTools} taskTools={setTaskToolsHost}
        activeTaskCount={(onlyManual?index?.inboxTaskCount:index?.activeTaskCount) ?? 0} theme={followSystem ? 'system' : theme} settings={()=>configure(true)} selectTheme={selectTheme}
        notes={returnToNotes} tasks={() => openTasks()} create={() => showCreate('new')} graph={openGraph}
        canvas={() => showCreate('canvas')} database={() => showCreate('base')} today={daily} properties={openProperties}
        share={beginShare} review={()=>utility('review')} assets={()=>utility('assets')} brokenLinks={openBrokenLinks} />
<AppSidebar actions={actions} session={session} routes={routes} documents={documents} />

      <PaneLayout panes={panes} tabHost={splitTabs} notes={notes} main={draft?.path} mainText={draft?.text} busy={busy} run={run} open={open}
        closePage={closePane} tabHistory={tabHistory} star={toggleFavorite} favorites={shortcuts.favorites} history={showVersions} followWiki={followWiki} followLink={followLink}
        join={mergePages} index={index} hidden={taskMode} attachments={addAttachments}
        refresh={async()=>{if(workspace)await refreshFiles(workspace.root)}}>
      <main className="work">
<WorkspaceNotices session={session} actions={actions} routes={routes} documents={documents} />
        {activeTab.kind==='attachment'&&workspace?<Suspense fallback={<p>正在读取附件…</p>}><AttachmentViewer key={workspace.root+activeTab.path} root={workspace.root} path={activeTab.path}/></Suspense>:activeTab.kind==='pdf'&&workspace?<Suspense fallback={<p>正在打开 PDF…</p>}><PdfView key={activeTab.path} root={workspace.root} path={activeTab.path}/></Suspense>
        :activeTab.kind==='share'&&workspace?<Suspense fallback={null}><Share key={workspace.root} files={[...available]} source={shareSource} submit={async r=>{
         const result=await hostPlatform.history.transfer(workspace.root,r);
         if(r.format==='import'&&result.ok?.length&&workspaceRef.current?.root===workspace.root)await refreshFiles(workspace.root);
         return result;
        }}/></Suspense>
        :activeTab.kind==='review'&&workspace?<Suspense fallback={null}><Review key={workspace.root} root={workspace.root} open={openResource} links={openBrokenLinks} busy={busy}
           invoke={(request,done,fail)=>void run(async()=>{
             try{const blocked=panes.current.current.groups.flatMap(g=>g.pages.map(p=>p.path));
              const result=await hostPlatform.knowledge.batchReplace(workspace.root,request,blocked);
              done(result);if(request.kind==='apply'||request.kind==='undo')await refreshFiles(workspace.root)
             }catch(e){fail(describe(e))}
           })}/></Suspense>
        :activeTab.kind==='assets'&&workspace?<Suspense fallback={<p>正在读取附件…</p>}><Assets root={workspace.root} open={openResource}/></Suspense>
        :activeTab.kind === 'properties' && workspace ?
          <Suspense fallback={<p className="base-notice">正在加载笔记属性…</p>}>
            <PropertiesView key={workspace.root + ':properties'} root={workspace.root} index={index} busy={busy} open={open}
              save={(change) => saveProperty(change, workspace.root, activeTab.id)} />
          </Suspense>
          : activeTab.kind === 'base' && workspace ?
          <Suspense fallback={<p className="base-notice">正在加载数据库视图…</p>}>
            <BaseView key={workspace.root + ':' + activeTab.path} root={workspace.root} path={activeTab.path}
              index={index} busy={busy} open={open} save={(change) => saveProperty(change, workspace.root, activeTab.id)}
              onBatchSaved={async () => { await refreshIndex(workspace.root); }} />
          </Suspense>
          : activeTab.kind === 'broken-links' && workspace ?
          <Suspense fallback={<p className="base-notice">正在加载断链检查…</p>}>
            <BrokenLinksPanel key={workspace.root + ':broken-links'} root={workspace.root} busy={busy}
              openNote={async (target, line) => { await open(target, line); }}
              onFixed={async () => { await refreshFiles(workspace.root); }} />
          </Suspense>
          : activeTab.kind === 'tasks' && workspace ?
          <Suspense fallback={<p className="base-notice">正在加载任务中心…</p>}>
            <TaskCenter key={workspace.root} root={workspace.root} index={index} busy={busy}
              open={task=>{
                if(task.inbox)void run(async()=>{const data=await hostPlatform.vault.read(task.path);
                  if(!data||data.revision!==task.revision)throw Error('任务来源已变化，请刷新。');
                  sourceView({task,text:data.text});
                });else void open(task.path,task.line,task.revision)
              }} change={updateTask}
              create={createInboxTask} edit={editInboxTask} remove={deleteInboxTask} move={moveInboxTask}
              clearCompleted={clearInboxCompleted} reminderSettings={currentTaskReminder?.settings ?? null}
              saveReminderSettings={saveTaskReminder} view={taskFilters} changeView={changeTaskView}
              toolsHost={taskToolsHost} sidebarHost={taskSidebarHost} statsHost={taskStatsHost} position={taskPosition}
              quickAddRequested={quickAddRequested}
              initialTask={taskSeed} onQuickAddHandled={() => {setQuickAddRequested(0);seed(undefined)}}
              onImported={async () => { await refreshFiles(workspace.root); }} />
          </Suspense>
          : activeTab.kind === 'graph' ? <Suspense fallback={<p className="base-notice">正在加载关系图谱…</p>}><GraphView key={activeTab.focus ?? 'all'} data={graph} focus={activeTab.focus} open={open} /></Suspense> : draft ? <>
<EditorSurface routes={routes} session={session} actions={actions} documents={documents} />
        </> : <section className="welcome">
<WelcomeActions session={session} actions={actions} documents={documents} />
        </section>}
      </main>
      </PaneLayout>

<AppInspector actions={actions} session={session} documents={documents} routes={routes} />
    </div>
    <footer className="status">
      <UpdateBar/>
      {jobId&&<Background key={jobId} id={jobId}/>}
      {taskMode ? <div className="task-stats" ref={setTaskStatsHost} role="status" /> :
      <SaveStatus auto={auto} editor={focusedNote?.path.endsWith('.base')?undefined:focusedKey} normal={independent?pageStatus(independent):status}
        error={independent?independent.error:saveError} retry={independent?
          independent.error&&!independent.conflict?()=>void run(async()=>{await panes.save(panes.focusId,independent.path,false,true)}):undefined:
          saveState==='error'&&!inConflict?()=>void run(async()=>{await save(false,false,true)}):undefined}/>}
      {!taskMode&&panes.layout.groups.some(g=>g.pages.some(p=>p.conflict || p.error))&&
        <button className="locate-failed" title="定位未能保存的窗格" onClick={()=>{
          const target=panes.current.current.groups.flatMap(g=>g.pages).find(p=>p.conflict||p.error);
          if(target)panes.locate(target.path);
        }}>定位异常窗格</button>}
      {!taskMode && focusedNote && <span>{focusedNote.path}<span className="status-separator">·</span>{wordCount!==null&&(statsText===reportText?wordCount+' 字词 · ':'统计中 · ')}{focusedNote.text.length} 字符</span>}
      {workspace&&<SyncStatus sync={sync}/>}
    </footer>
<AppDialogs session={session} routes={routes} actions={actions} documents={documents} />
  </div>;

}
