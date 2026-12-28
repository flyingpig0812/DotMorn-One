import { platform as hostPlatform } from '../../platform/index.ts';
import { Settings } from '../features/settings/Settings.tsx';
import { loadFeature as lazy } from './lazy-load.ts';
import { Suspense } from 'react';
import { X } from 'lucide-react';
import { FileContextMenu } from '../features/files/FileContextMenu.tsx';
import { FileActions } from '../features/files/FileActions.tsx';
import { LinkChoices,SearchDialog } from '../features/knowledge/KnowledgePanels.tsx';
import { noteTitle as titleFor } from '../../shared/format.ts';
import type { KnowledgeStateModel } from '../features/knowledge/useKnowledgeState.ts';
import type { WorkspaceStateModel } from '../features/workspace/useWorkspaceState.ts';
import type { LibraryUiModel } from './useLibraryUi.ts';
import type { NavigationModel } from '../features/workspace/useNavigation.ts';
import type { GitStateModel } from '../features/sync/useGitState.ts';
import type { DraftStateModel } from '../features/editor/useDraftState.ts';
import type { LayoutModel } from './useLayout.tsx';
import type { GitActionsModel } from '../features/sync/useGitActions.ts';
import type { WorkspaceDerivedModel } from '../features/workspace/useWorkspaceDerived.ts';
import type { FileActionsModel } from '../features/files/useFileActions.ts';
import type { DocumentSaveModel } from '../features/editor/useDocumentSave.ts';
import type { DraftRecoveryModel } from '../features/recovery/useDraftRecovery.ts';
import type { DocumentTabsModel } from '../features/tabs/useDocumentTabs.ts';
import type { WorkspaceModel } from '../features/workspace/useWorkspace.ts';
import type { TabStateModel } from '../features/tabs/useTabState.ts';
import type { AppearanceStateModel } from '../features/settings/useAppearanceState.ts';
const BackupPanel=lazy(()=>import('../features/recovery/BackupPanel.tsx').then(m=>({default:m.BackupPanel})));
const Sessions=lazy(()=>import('../features/workspace/Sessions.tsx').then(m=>({default:m.Sessions})));
const Recent = lazy(() => import('../features/workspace/LibraryExtras.tsx').then(m => ({default: m.Recent})));
const Templates = lazy(() => import('../features/workspace/LibraryExtras.tsx').then(m => ({default: m.Templates})));
const GitPanel = lazy(() => import('../features/sync/GitPanel.tsx').then((module) => ({ default: module.GitPanel })));
const GitConflictPanel = lazy(() => import('../features/sync/GitConflictPanel.tsx').then((module) => ({ default: module.GitConflictPanel })));
const GitHistoryPanel = lazy(() => import('../features/sync/GitHistoryPanel.tsx').then((module) => ({ default: module.GitHistoryPanel })));
const DraftRecovery = lazy(()=>import('../features/recovery/DraftRecovery.tsx').then(m=>({default:m.DraftRecovery})));
type Props={session:{knowledgeStatePort:KnowledgeStateModel;workspaceStatePort:WorkspaceStateModel;libraryUiPort:LibraryUiModel;gitStatePort:GitStateModel;draftStatePort:DraftStateModel;tabStatePort:TabStateModel;appearanceStatePort:AppearanceStateModel};routes:{navigationPort:NavigationModel};actions:{layoutPort:LayoutModel;gitActionsPort:GitActionsModel;fileActionsPort:FileActionsModel;draftRecoveryPort:DraftRecoveryModel;workspacePort:WorkspaceModel};documents:{workspaceDerivedPort:WorkspaceDerivedModel;documentSavePort:DocumentSaveModel;documentTabsPort:DocumentTabsModel}};
export function AppDialogs({session,routes,actions,documents}:Props){
const {knowledgeStatePort,workspaceStatePort,libraryUiPort,gitStatePort,draftStatePort,tabStatePort,appearanceStatePort}=session;
const {navigationPort}=routes;
const {layoutPort,gitActionsPort,fileActionsPort,draftRecoveryPort,workspacePort}=actions;
const {workspaceDerivedPort,documentSavePort,documentTabsPort}=documents;
const {searchTag,shortcuts,setSearchTag,linkOptions,setLinkOptions,shortcutsRef}=knowledgeStatePort;
const {workspace,index,workspaceRef}=workspaceStatePort;
const {focusCard,fileAction,setFileAction,createAs,setCreateAs,name,setName,template,setTemplate,recentAt,setIndexPage,configure,recentMenu,tpl,libraryTemplates,origin,sourceView,historyOpen,versionFile,historyVisible,versionFor,settings,networkPage,indexPage,syncPage,startSyncPage}=libraryUiPort;
const {open}=navigationPort;
const {gitHistory,historyVersion,setGitHistory,setHistoryVersion,gitDiff,setGitDiff,gitConflict,setGitConflict,gitState,gitNotice}=gitStatePort;
const {busy,closePrompt,message,setMessage,view,draftRef,editorKey,review,recovery,showRecovery,deferRecovery,saveOptions,setSaveOptions,setClosePrompt}=draftStatePort;
const {compared,inConflict,changed}=layoutPort;
const {compareGitHistory,loadGitHistory,resolveGitConflict,showGitHistory,refreshGit,gitAction,openGitConflict}=gitActionsPort;
const {visible,templates,notes}=workspaceDerivedPort;
const {chooseFileAction,putInPane,showCreate,saveBeforeFileChange,moveFile,trashFile,addFolder,restoreFile,purgeFile,createNote}=fileActionsPort;
const {run,focusedNote,panes,sync,updateDraft,auto,editingDocuments,save}=documentSavePort;
const {refreshFiles,applyRecovery,refreshDrafts,manageDrafts}=draftRecoveryPort;
const {toggleFavorite,updateEntries,acceptNote,setDocument}=documentTabsPort;
const {closeLibrary,chooseVault,restoreWorkspace,allowCloseWithLayout}=workspacePort;
const {setMode,tabsRef,layoutRef}=tabStatePort;
const {themeWriter,theme,setTheme}=appearanceStatePort;
return <>
    {searchTag !== null && <SearchDialog key={workspace?.root} initialTag={searchTag} recent={shortcuts.recent} index={index} close={() => setSearchTag(null)} open={(path,line,revision) => {
      if(workspaceRef.current?.root!==workspace?.root) return;
      setSearchTag(null);
      focusCard(undefined);
      void open(path,line,revision);
    }} />}
    {linkOptions.length > 0 && <LinkChoices options={linkOptions} close={() => setLinkOptions([])} open={(path) => {
      setLinkOptions([]);
      void open(path);
    }} />}
    {gitHistory && <Suspense fallback={null}><GitHistoryPanel file={gitHistory.file} history={gitHistory.history} version={historyVersion}
      busy={busy} error={closePrompt ? '' : message}
      blocked={(compared?compared.conflict:inConflict) ? '请先处理磁盘上的外部修改。' : (compared?compared.text!==compared.baseline.text:changed) ? '当前笔记有未保存修改，请先处理草稿。' : ''}
      compare={compareGitHistory} load={loadGitHistory} close={() => {
        setMessage('');
        setGitHistory(null);
        setHistoryVersion(null);
      }} /></Suspense>}
    {gitDiff && <div className="modal-layer">
      <section className="modal search-modal diff-modal" role="dialog" aria-modal="true" aria-labelledby="diff-title"
        onKeyDown={(event) => { if (event.key === 'Escape') setGitDiff(null); }}>
        <div className="search-heading">
          <h2 id="diff-title">Git 差异</h2>
          <button type="button" autoFocus className="icon-button" aria-label="关闭差异" onClick={() => setGitDiff(null)}><X size={17} /></button>
        </div>
        <p>{gitDiff.path}</p><pre>{gitDiff.text}</pre>
        {/\.(md|canvas)$/i.test(gitDiff.path) && <button className="button" onClick={() => {
          setGitDiff(null);
          void open(gitDiff.path);
        }}>打开文件</button>}
      </section>
    </div>}
    {gitConflict && <Suspense fallback={null}><GitConflictPanel conflict={gitConflict} busy={busy} error={message}
      close={() => { if (!busy) { setGitConflict(null); setMessage(''); } }} resolve={resolveGitConflict} /></Suspense>}
    {fileAction?.kind === 'menu' ? <FileContextMenu key={fileAction.entry.path} action={fileAction}
      entries={visible} favorites={shortcuts.favorites} busy={busy} error={message} root={workspace!.root}
      choose={chooseFileAction} pane={putInPane} begin={showCreate} openTab={path=>void open(path,undefined,undefined,true)}
      fileTool={(path,tool)=>void run(async()=>{
        const root=workspace!.root;
        if(tool==='duplicate' && !(await saveBeforeFileChange())) return;
        const copy=await hostPlatform.vault.fileTool(root,path,tool);
        setFileAction(null);
        if(copy) {await refreshFiles(root);setFileAction({kind:'rename',entry:{name:copy.split('/').at(-1)!,path:copy}});}
      })} toggleFavorite={toggleFavorite} move={moveFile} trash={trashFile} />
      : fileAction && fileAction.kind !== 'rename' && <FileActions key={fileAction.kind} action={fileAction}
        busy={busy} error={message} close={() => chooseFileAction(null)} choose={chooseFileAction}
        createFolder={addFolder} move={moveFile} restore={restoreFile} purge={purgeFile} />}
    {(createAs==="copy" || createAs==="daily") && <div className="modal-layer">
      <form className="modal" aria-modal="true" role="dialog" aria-labelledby="new-title"
        onSubmit={(event) => { event.preventDefault(); createNote(); }} onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) { setCreateAs(null); setMessage(''); }
        }}>
        <h2 id="new-title">{createAs === 'copy' ? '另存为副本' : '创建今日笔记'}</h2>
        {createAs !== 'daily' && <>
          <label htmlFor="note-name">笔记名称</label>
          <input id="note-name" autoFocus value={name} onChange={(event) => setName(event.target.value)}
            placeholder="输入名称" maxLength={120} disabled={busy} />
        </>}
        {createAs === 'daily' && templates.length > 0 && <select className="template-select"
          autoFocus={createAs === 'daily'} aria-label="笔记模板" value={template}
          onChange={(event) => setTemplate(event.target.value)} disabled={busy}>
          <option value="">空白笔记</option>
          {templates.map((choice) => <option key={choice.path} value={choice.path}>{choice.path.slice('Templates/'.length)}</option>)}
        </select>}
        {message && <p className="modal-error" role="alert">{message}</p>}
        <div className="modal-actions">
          <button type="button" className="button" disabled={busy} onClick={() => { setCreateAs(null); setMessage(''); }}>取消</button>
          <button type="submit" className="button primary" disabled={busy || (createAs !== 'daily' && !name.trim())}>创建</button>
        </div>
      </form>
    </div>}
    <Suspense fallback={null}>
    {recentAt&&<Recent {...recentAt} current={workspace} close={closeLibrary}
      settings={()=>{setIndexPage(true);configure(true)}}
      create={name=>chooseVault(undefined,undefined,{name,sample:false})} choose={chooseVault} dismiss={()=>recentMenu(undefined)}/>}
    {workspace && tpl && <Templates root={workspace.root} list={templates} title={focusedNote&&/\.md$/i.test(focusedNote.path)?titleFor(focusedNote.path):undefined}
      close={()=>libraryTemplates(false)} open={path=>{libraryTemplates(false);void open(path)}}
      create={()=>{libraryTemplates(false);void run(async()=>{
        if(!workspace.entries.some(e=>e.children&&e.path.toLowerCase()==='templates'))await hostPlatform.vault.createFolder(workspace.root,'','Templates');
        updateEntries(await hostPlatform.vault.list());
        setTimeout(()=>showCreate('new','Templates'),0);
      })}} insert={text=>{
        const editor=panes.active?panes.editors.current.get(panes.focusId):view.current;
        libraryTemplates(false);
        if(editor&&!editor.state.readOnly){editor.dispatch(editor.state.replaceSelection(text));editor.focus()}
      }}/>}
    </Suspense>
    {origin&&<div className="modal-layer"><section className="modal prefs" role="dialog" aria-label="任务来源" aria-modal="true"
      onKeyDown={e=>{if(e.key==='Escape')sourceView(null)}}>
      <header><strong>任务来源 · 只读</strong><button className="icon-button" autoFocus onClick={()=>sourceView(null)}><X size={16}/></button></header>
      <small>{origin.task.path} · 第 {origin.task.line} 行</small>
      <pre className="template-preview">{origin.text.split(/\r\n?|\n/).map((line,i)=>i+1===origin.task.line?
        <mark key={i} ref={el=>{el?.scrollIntoView({block:'center'})}}>{line+'\n'}</mark>:line+'\n')}</pre>
    </section></div>}
    {historyOpen && workspace && <Suspense fallback={null}><BackupPanel root={workspace.root} filterPath={versionFile}
      git={versionFile&&sync.state.config.provider==='git'?()=>{historyVisible(false);showGitHistory(versionFile);versionFor('')}:undefined}
      close={()=>{historyVisible(false);versionFor('')}}
      refresh={async()=>{await refreshFiles(workspace.root);await panes.refresh();
        const old=draftRef.current;
        if(old){const n=await hostPlatform.vault.read(old.path);if(n&&old.text===old.baseline.text&&old.baseline.revision!==n.revision)acceptNote(old.path,n)} }}
      draft={async(path,text)=>{
        if(panes.owner(path))throw Error('请先把该文件移回主编辑组。');
        if(!await saveBeforeFileChange())throw Error('请先处理当前草稿。');
        const disk=await hostPlatform.vault.read(path);
        if(!disk||!notes.some(n=>n.path===path))throw Error('请恢复为副本后编辑。');
        setDocument(path,disk);updateDraft({...draftRef.current!,text,manualOnly:true,resume:undefined,editorKey:++editorKey.current});
        setMode('即时预览');
      }}/></Suspense>}
    {review && workspace && <Suspense fallback={null}><DraftRecovery root={workspace.root} data={recovery}
      busy={busy} apply={applyRecovery} refresh={()=>refreshDrafts(workspace.root)}
      close={()=>{showRecovery(false);deferRecovery(true)}}/></Suspense>}
    {settings && <Settings saveTheme={themeWriter.save} initialNetwork={networkPage} initialIndex={indexPage} sync={sync} startPage={syncPage} refreshGit={refreshGit}
      git={<Suspense fallback={<p>正在加载 Git 面板…</p>}><GitPanel root={workspace?.root??''} clone={url=>chooseVault(undefined,url)}
          busy={busy||sync.state.busy} state={gitState} notice={gitNotice}
          refresh={refreshGit} act={gitAction} showDiff={path=>void run(async()=>{setGitDiff({path,text:await hostPlatform.sync.gitDiff(path)})})}
          openConflict={openGitConflict}/></Suspense>}
      dirty={busy||auto.pending||editingDocuments().some(d=>d.dirty||d.conflict)} hidden={historyOpen||review||!!gitConflict||!!gitHistory||!!gitDiff} saveOptions={saveOptions} commitSaveOptions={setSaveOptions}
      layouts={cancel => workspace && <Suspense fallback={null}><Sessions key={workspace.root} root={workspace.root}
        session={{...tabsRef.current,...layoutRef.current,...shortcutsRef.current}} panes={panes.snapshot()}
        load={item=>{cancel();void run(async()=>{
          if(!await saveBeforeFileChange())return;
          const next=await hostPlatform.workspace.layout(workspace.root,{...item.session,...shortcutsRef.current});
          const wanted=[...item.session.tabs.flatMap(t=>'path' in t?[t.path]:[]),...item.panes.groups.flatMap(g=>g.paths)];
          await restoreWorkspace(next,item.panes);
          const missing=wanted.filter(p=>!panes.owner(p)&&!tabsRef.current.tabs.some(t=>'path' in t&&t.path===p));
          if(missing.length)setMessage('布局中未能打开的文件 · '+missing.join('、'));
        })}}/></Suspense>}
      manage={manageDrafts} draftCount={recovery.items.length} backups={async()=>{
      let ok=false;
      await run(async()=>{ok=await saveBeforeFileChange();if(ok)historyVisible(true)});
      return ok;
    }} root={workspace?.root??''} theme={theme} done={value=>{if(value)setTheme(value);configure(false);startSyncPage(undefined)}}/>}
    {closePrompt && <div className="modal-layer">
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="close-title">
        <h2 id="close-title">还有未保存的修改</h2>
        <p>关闭前可以保存笔记，或继续编辑。</p>
        {message && <p className="modal-error" role="alert">{message}</p>}
        <div className="modal-actions">
          <button className="button" disabled={busy} onClick={() => { void run(()=>allowCloseWithLayout(true)); }}>放弃并关闭</button>
          <button className="button" autoFocus disabled={busy} onClick={() => setClosePrompt(false)}>继续编辑</button>
          <button className="button primary" disabled={busy || inConflict} onClick={() => {
            void run(async () => { if (await save(true,false,true)) await allowCloseWithLayout(); });
          }}>保存并关闭</button>
        </div>
      </section>
    </div>}
</>;
}
