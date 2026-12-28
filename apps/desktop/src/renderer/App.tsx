import {hasFileRequest,onFileRequest,takeFileRequest} from '../platform/associated.ts';
import {platform as hostPlatform} from '../platform/index.ts';
import {UpdateBar,UpdateDialog} from './UpdateDialog.tsx';
import {Background} from './Background.tsx';
import {jump,type Stop,type Route} from '../shared/locations.ts';
import {closedLimit, defaultRestore, mergePaneTabs, restorePreferences, validClosed, type Closed, type TabHistory} from '../shared/workspace-view.ts';
import {SidebarGrip} from './SidebarGrip.tsx';
import {SyncStatus,useVaultSync,type SyncPage} from './use-vault-sync.tsx';
import {Settings,initDisplay,currentLayout,command,bindings} from './Settings.tsx';
import {usePanes,PaneLayout,pageStatus,savedPanes,type SavedPanes,type OpenPane} from './Panes.tsx';
import {SaveStatus,ConflictCompare} from './SaveStatus.tsx';
import {defaultSaves, recoverBatch, saveReason, type DraftRow, type DraftAction, type DraftInfo, type DraftKey, type DraftList} from '../shared/drafts.ts';
import {useAutoSave} from './useAutoSave.ts';
import type {Editing} from './auto-save.ts';
import {flushSync} from 'react-dom';
import {loadFeature as lazy} from './lazy-load.ts';
import {compressChoice} from './image-tools.ts';
import { Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from 'codemirror';
import { ArrowUpRight, Bell, BookOpen, Code2, Columns2, Copy, FilePlus2, FileText, FolderOpen, LibraryBig, GitBranch,
  FolderPlus, History, ListTree, PencilLine, Save, Search, Star, TableProperties, Trash2, X } from 'lucide-react';
import type { Backlink, DesktopApi, Entry, IndexState, Note, NoteChoice, NotePropertyChange, TaskDeadlineFilter, TaskDraft, TaskInboxDestination, TaskItem, TaskReminderSettings, TaskReminderState, Workspace } from '../shared/contracts.ts';
import { captureEditor, Editor, goToLine, lockEditor, format } from './EditorEntry.tsx';
import {NoteHeader} from './NoteHeader.tsx';
import { EditorToolbar } from './EditorToolbar.tsx';
import { applyTheme } from './theme.ts';
import { createThemeWriter } from './theme-save.ts';
import type { Theme, ThemeChoice } from '../shared/theme.ts';
import { initialLayout } from '../shared/preferences.ts';
import { NewEntry, TreeOptions, visibleFiles, type CreateKind } from './TreeTools.tsx';
import { readLocal, writeLocal,useLocal } from './local.ts';
import { AttachmentToggle } from './TreeAttachments.tsx';
import { FileTree } from './Files.tsx';
import { FileContextMenu } from './FileContextMenu.tsx';
import { FileActions, type FileAction } from './FileActions.tsx';
import { attachmentType, under, type MovePreview, type MoveRequest, type TrashItem } from '../shared/file-management.ts';
import { navigationTrace } from './navigation.ts';
import { BacklinkList, LinkChoices, QuickAccessPanel, SearchDialog, TagList } from './KnowledgePanels.tsx';
import { expandTemplate, isTemplate, noteChoices, wikiResolver } from '../shared/knowledge.ts';
import type { EditorMode, GitAction, GitConflict, GitHistory, GitHistoryVersion, GitState, GraphData, WorkTab } from '../shared/workbench.ts';
import { inboxView, taskView, type TaskView } from '../shared/task-view.ts';
import { LibraryTools, WorkbenchBar } from './Workbench.tsx';
import { WorkspaceNavigation } from './WorkspaceNavigation.tsx';
const BackupPanel=lazy(()=>import('./BackupPanel.tsx').then(m=>({default:m.BackupPanel})));
const Share=lazy(()=>import('./Share.tsx'));
const Sessions=lazy(()=>import('./Sessions.tsx').then(m=>({default:m.Sessions})));
const Recent = lazy(() => import('./LibraryExtras.tsx').then(m => ({default: m.Recent})));
const Templates = lazy(() => import('./LibraryExtras.tsx').then(m => ({default: m.Templates})));
const Outgoing = lazy(() => import('./LibraryExtras.tsx').then(m => ({default: m.Outgoing})));
const NoteOutline = lazy(() => import('./NoteOutline.tsx'));
const Preview = lazy(() => import('./Preview.tsx').then((module) => ({ default: module.Preview })));
const Review=lazy(()=>import("./Review.tsx"));
const Assets=lazy(()=>import('./Assets.tsx'));
import {external,settings as assetSettings,sendFiles} from './attachment-ui.tsx';
import {errors,viewer,restricted} from '../shared/attachment-formats.ts';
const AttachmentViewer=lazy(()=>import('./AttachmentViewer.tsx'));
const PdfView=lazy(()=>import('./PdfView.tsx'));
const CanvasView = lazy(() => import('./Diagrams.tsx').then((module) => ({ default: module.CanvasView })));
const GraphView = lazy(() => import('./Diagrams.tsx').then((module) => ({ default: module.GraphView })));
const GitPanel = lazy(() => import('./GitPanel.tsx').then((module) => ({ default: module.GitPanel })));
const GitConflictPanel = lazy(() => import('./GitConflictPanel.tsx').then((module) => ({ default: module.GitConflictPanel })));
const GitHistoryPanel = lazy(() => import('./GitHistoryPanel.tsx').then((module) => ({ default: module.GitHistoryPanel })));
const TaskCenter = lazy(() => import('./TaskCenter.tsx').then((module) => ({ default: module.TaskCenter })));
const PropertiesView = lazy(() => import('./PropertiesView.tsx').then((module) => ({ default: module.PropertiesView })));
const BaseView = lazy(() => import('./BaseView.tsx').then((module) => ({ default: module.BaseView })));
const DraftRecovery = lazy(()=>import('./DraftRecovery.tsx').then(m=>({default:m.DraftRecovery})));
const BrokenLinksPanel = lazy(() => import('./BrokenLinksPanel.tsx').then((module) => ({ default: module.BrokenLinksPanel })));

declare global {
  interface Window { desktop: DesktopApi }
}

type Draft = {
  path: string;
  baseline: Note;
  text: string;
  editorKey: number;
  resume?: ReturnType<typeof captureEditor>;
  conflict?: Note | null;
  selection?: {anchor:number;head:number};
  recovered?: DraftKey;
  manualOnly?: boolean;
};

const desktop = hostPlatform.desktop;

function workspacePaths(entries: Entry[]) {
  const files = new Set<string>();
  function walk(items: Entry[]) {
    for (const item of items) {
      if (item.managed) continue;
      if (item.children) walk(item.children);
      else files.add(item.path);
    }
  }
  walk(entries);
  return files;
}
const titleFor = (path: string) => path.split('/').at(-1)!.replace(/\.(md|canvas)$/i, '');
const isCanvas = (path: string) => /\.canvas$/i.test(path);
const firstTab: WorkTab = { id: 'home:0', kind: 'home' };

function describe(error: unknown) {
  if (error instanceof Error) {
    if (/EEXIST/.test(error.message)) return '该名称已存在，请使用另一个名称。';
    if (/EPERM|EACCES|EBUSY/.test(error.message)) return '文件暂时无法写入，请检查权限或是否被其他程序占用。';
    return error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
  }
  return String(error);
}

export function App({ initialTheme }: { initialTheme: Theme }) {
  const [origin,sourceView]=useState<{task:TaskItem;text:string}|null>(null);
  const [historyOpen,historyVisible]=useState(false);
  const [versionFile,versionFor]=useState('');
  const [syncPage,startSyncPage]=useState<SyncPage>();
  const [remoteStart,selectRemote]=useState(false);
  const [tpl,libraryTemplates]=useState(false),[recentAt,recentMenu]=useState<{x:number;y:number}>();
  const [settings,configure]=useState(false);
  useEffect(()=>initDisplay(),[]);
  const [theme, setTheme] = useState(initialTheme);
  const [themeWriter] = useState(() => createThemeWriter(value => hostPlatform.shell.setTheme(value)));
  const [appearance] = useLocal('appearance', initialLayout);
  const followSystem = appearance.system === true;
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [onlyManual]=useLocal('task-only:'+workspace?.root,false);
  const workspaceRef = useRef<Workspace | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const view = useRef<EditorView | null>(null);
  const editorKey = useRef(0);
  const [mode, setMode] = useState<EditorMode>('即时预览');
  const [busy, setBusy] = useState(true);
  const busyRef = useRef(true);
  const operation = useRef(0);
  const [saveError,setSaveError]=useState('');
  const queuedClose=useRef<(()=>void)|null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [saveOptions,setSaveOptions]=useState(defaultSaves);
  const [recovery,setRecovery]=useState<DraftList>({items:[],damaged:0});
  const [review,showRecovery]=useState(false);
  const [later,deferRecovery]=useState(false);
  const auto=useAutoSave(saveOptions,{
    docs: editingDocuments, warn:setMessage,
    view: doc=>doc.windowId==='main'?view.current:
      panes.page(doc.windowId)?.key===doc.key?panes.editors.current.get(doc.windowId):null,
    blocked:commit=>busyRef.current || (commit && (closePrompt || createAs==='copy')),
    save: backgroundSave,
  });
  const panes=usePanes(setMessage,auto);
  const sync=useVaultSync(workspace?.root||'',()=>editingDocuments().filter(d=>d.dirty||d.conflict||d.recovered).map(d=>d.path),
    ()=>busyRef.current||auto.pending||settings||review,page=>{startSyncPage(page);configure(true)});
  const independent=panes.active?.path!==draft?.path?panes.active:undefined;
  const focusedNote=independent??draft;
  const putInPane:OpenPane=(path,side)=>void run(async()=>{
    const root=workspaceRef.current?.root;
    if(!root||!await saveBeforeFileChange())return;
    await panes.add(root,path,side);
    if(side==='window'){
      const old=tabsRef.current;
      const list=old.tabs.filter(t=>!('path' in t && t.path===path));
      if(list.some(t=>t.id===old.active))applyTabs(list,old.active);
      else {const home=newHome();applyTabs([...list,home],home.id);updateDraft(null)}
    }
  });
  async function mergePages(paths:string[]){
    if(!paths.length || !await save())return false;
    const list=tabsRef.current.tabs.slice();
    let last:WorkTab|undefined;
    for(const path of paths) {
      last=list.find(t=>'path' in t&&t.path===path);
      if(!last){const id='tab:'+crypto.randomUUID();last=/\.base$/i.test(path)?{kind:'base',path,id}:{kind:'document',path,id};list.push(last)}
    }
    if(!last || !('path' in last))return false;
    const n=last.kind==='document'?await hostPlatform.vault.read(last.path):null;
    if(last.kind==='document' && !n)throw Error('文件已移动或删除，已保留原窗格。');
    applyTabs(list,last.id);panes.focus();
    if(n)acceptNote(last.path,n);else updateDraft(null);
    return true;
  }
  const [createAs, setCreateAs] = useState<CreateKind | 'copy' | 'daily' | null>(null);
  const [name, setName] = useState('');
  const [createFolder, setCreateFolder] = useState('');
  const [fileAction, setFileAction] = useState<FileAction | null>(null);
  const [template, setTemplate] = useState('');
  const [tabs, setTabs] = useState<WorkTab[]>([firstTab]);
  const [active, setActive] = useState(firstTab.id);
  const tabsRef = useRef<{ tabs: WorkTab[]; active: string; lastNoteTab: string | null }>({
    tabs: [firstTab], active: firstTab.id, lastNoteTab: firstTab.id,
  });
  const nextTab = useRef(0);
  const [panels, setPanels] = useState({ left: true, right: true });
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [width,setWidth]=useState(window.innerWidth);
  const [manual,override]=useState({rail:false,right:false});
  useEffect(()=>{
    const resize=()=>setWidth(window.innerWidth);
    window.addEventListener('resize',resize);
    return ()=>window.removeEventListener('resize',resize);
  },[]);
  const [taskSidebar, setTaskSidebar] = useState(true);
  const [taskFilters, setTaskFilters] = useState(inboxView);
  const [splitTabs,setSplitTabs]=useState<HTMLDivElement|null>(null);
  const [taskToolsHost, setTaskToolsHost] = useState<HTMLDivElement | null>(null);
  const [taskSidebarHost, setTaskSidebarHost] = useState<HTMLDivElement | null>(null);
  const [taskStatsHost, setTaskStatsHost] = useState<HTMLDivElement | null>(null);
  const taskPosition = useRef({ scroll: 0, limit: 0 });
  const notePosition = useRef<{ path: string; revision: string; state: ReturnType<typeof captureEditor> } | null>(null);
  const layout = { mode, panels, railCollapsed, taskSidebar, taskView: taskFilters };
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [leftView, setLeftView] = useState<'files' | 'tags' | 'shortcuts'>('files');
  const [shortcuts, setShortcuts] = useState({ favorites: [] as string[], recent: [] as string[] });
  const shortcutsRef = useRef(shortcuts);
  const [rightView, setRightView] = useState<'outline' | 'backlinks'|'out'>('outline');
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [gitState, setGitState] = useState<GitState | null>(null);
  const [gitNotice, setGitNotice] = useState('');
  const [gitDiff, setGitDiff] = useState<{ path: string; text: string } | null>(null);
  const [gitConflict, setGitConflict] = useState<GitConflict | null>(null);
  const [gitHistory, setGitHistory] = useState<{ file: string; history: GitHistory } | null>(null);
  const [historyVersion, setHistoryVersion] = useState<GitHistoryVersion | null>(null);
  const [searchTag, setSearchTag] = useState<string | null>(null);
  const [index, setIndex] = useState<IndexState | null>(null);
  const [taskReminder, setTaskReminder] = useState<TaskReminderState | null>(null);
  const [pendingReminder, requestReminder] = useState<{root:string; filter:TaskDeadlineFilter|null}>();
  const [quickAddRequested, setQuickAddRequested] = useState(0);
  const [backlinks, setBacklinks] = useState<Backlink[]>([]);
  const [linkOptions, setLinkOptions] = useState<NoteChoice[]>([]);
  const [closePrompt, setClosePrompt] = useState(false);
  const deferredDraft = useDeferredValue(draft);
  const displayText = deferredDraft?.path === draft?.path ? deferredDraft?.text ?? '' : draft?.text ?? '';
  const visible = useMemo(() => visibleFiles(workspace?.entries ?? []), [workspace?.entries]);
  const choices = useMemo(() => noteChoices(visible), [visible]);
  const notes = useMemo(() => choices.filter((choice) => !isTemplate(choice.path)), [choices]);
  const templates = useMemo(() => choices.filter((choice) => isTemplate(choice.path)), [choices]);
  const resolveWiki = useMemo(() => wikiResolver(notes), [notes]);
  // 超长笔记的统计与大纲待输入暂停后刷新，编辑和本地保存始终使用当前原文。
  const statsText=independent?.text??displayText;
  const [snapshot,sample]=useState<{key:string;text:string}>();
  const key=JSON.stringify([workspace?.root,focusedNote?.path]);
  useEffect(()=>{
    if(statsText.length<131072){sample(undefined);return}
    const timer=setTimeout(()=>sample({key,text:statsText}),420);
    return ()=>clearTimeout(timer);
  },[statsText,key]);
  const reportText=statsText.length<131072?statsText:snapshot?.key===key?snapshot.text:'';

  function editingDocuments(): Editing[] {
    const root=workspaceRef.current?.root;
    if(!root)return [];
    const rows:Editing[]=[];
    const d=draftRef.current;
    if(d)rows.push({key:String(d.editorKey),windowId:'main',root,path:d.path,text:d.text,
      revision:d.baseline.revision,dirty:d.text!==d.baseline.text,conflict:d.conflict!==undefined,
      recovered:d.recovered,manualOnly:d.manualOnly});
    if(panes.current.current.root===root)for(const g of panes.current.current.groups)for(const p of g.pages){
      if(p.path===d?.path || /\.base$/i.test(p.path))continue;
      rows.push({key:p.key,windowId:g.id,root,path:p.path,text:p.text,revision:p.baseline.revision,
        dirty:p.text!==p.baseline.text,conflict:!!p.conflict,recovered:p.recovered,manualOnly:p.manualOnly});
    }
    return rows;
  }

  const editingPaths=JSON.stringify(editingDocuments().filter(d=>d.dirty||d.conflict||d.recovered).map(d=>d.path));
  useEffect(()=>{
    if(workspace?.root)void hostPlatform.integrations.reportEditing(workspace.root,JSON.parse(editingPaths)).catch(()=>setMessage('无法更新编辑保护，请检查配置目录。'));
  },[workspace?.root,editingPaths]);

  async function backgroundSave(doc:Editing):Promise<boolean>{
    if(workspaceRef.current?.root!==doc.root)return false;
    operation.current++;
    if(doc.windowId==='main'){
      const d=draftRef.current;
      if(!d || String(d.editorKey)!==doc.key || d.path!==doc.path || d.text!==doc.text)return false;
      return save(false,true);
    }
    const page=panes.page(doc.windowId,doc.path);
    if(!page || page.key!==doc.key || page.text!==doc.text || page.path===draftRef.current?.path)return false;
    return panes.save(doc.windowId,doc.path,true);
  }

  function updateDraft(next: Draft | null) {
    const switched=draftRef.current?.editorKey!==next?.editorKey;
    if(switched) panes.jump.cancel();
    if(next && (switched || draftRef.current?.text!==next.text))
      navigationTrace('draft',{dirty:next.text!==next.baseline.text});
    draftRef.current = next;
    // 异步切页时，旧编辑器必须在恢复键盘输入之前卸载。
    if(switched || next?.text===next?.baseline.text){setSaveState('idle');setSaveError('')}
    if(switched) flushSync(()=>setDraft(next)); else setDraft(next);
  }

  function updateWorkspace(next: Workspace | null) {
    if(workspaceRef.current?.root!==next?.root) panes.jump.cancel();
    workspaceRef.current = next;
    setWorkspace(next);
  }

  function updateShortcuts(next: { favorites: string[]; recent: string[] }, persist = true) {
    const normalized = {
      favorites: [...new Set(next.favorites)].slice(0, 100),
      recent: [...new Set(next.recent)].slice(0, 20),
    };
    if (JSON.stringify(shortcutsRef.current) === JSON.stringify(normalized)) return;
    shortcutsRef.current = normalized;
    setShortcuts(normalized);
    const root = workspaceRef.current?.root;
    if (persist && root) {
      void hostPlatform.workspace.saveSession(root, { ...tabsRef.current, ...layoutRef.current, ...normalized })
        .catch((error) => setMessage('快捷入口保存失败：' + describe(error)));
    }
  }

  function toggleFavorite(path: string) {
    if (!/\.(md|canvas)$/iu.test(path)) return;
    const current = shortcutsRef.current;
    const favorites = current.favorites.includes(path)
      ? current.favorites.filter((item) => item !== path)
      : [path, ...current.favorites].slice(0, 100);
    updateShortcuts({ ...current, favorites });
  }

  function recordRecent(path: string) {
    if (!/\.(md|canvas)$/iu.test(path)) return;
    const current = shortcutsRef.current;
    updateShortcuts({ ...current, recent: [path, ...current.recent.filter((item) => item !== path)].slice(0, 20) });
  }

  function applyTabs(next: WorkTab[], activeId: string) {
    // 任务入口沿用旧会话中的 tasks 标识，仅在任务工作区激活时保留。
    const inTasks = activeId === 'tasks';
    const visible = inTasks ? next : next.filter((tab) => tab.kind !== 'tasks');
    const lastNoteTab = inTasks
      ? (visible.find((tab) => tab.id === tabsRef.current.lastNoteTab && tab.kind !== 'tasks') ??
        visible.find((tab) => tab.kind !== 'tasks'))?.id ?? null
      : activeId;
    tabsRef.current = { tabs: visible, active: activeId, lastNoteTab };
    setTabs(visible);
    setActive(activeId);
  }

  function showTab(tab: WorkTab, replaceHome: boolean, list = tabsRef.current.tabs) {
    const existing = list.findIndex((item) => 'path' in tab && 'path' in item ? item.path===tab.path : item.id===tab.id);
    if (existing>=0 && 'path' in tab) tab=list[existing];
    const previous = tabsRef.current;
    const current = list.findIndex((item) => item.id === (previous.active === 'tasks' ? previous.lastNoteTab : previous.active));
    const position = existing >= 0 ? existing : replaceHome && list[current]?.kind === 'home' ? current : -1;
    const next = [...list];
    if (position === -1) next.push(tab);
    else next[position] = tab;
    applyTabs(next, tab.id);
  }

  function newHome(): WorkTab {
    return { id: 'home:' + (++nextTab.current), kind: 'home' };
  }

  function setDocument(path: string, note: Note, replaceHome = true) {
    showTab({ id: 'tab:' + crypto.randomUUID(), kind: 'document', path }, replaceHome);
    acceptNote(path, note);
    recordRecent(path);
  }

  function acceptNote(path: string, note: Note) {
    const previous = notePosition.current;
    notePosition.current = null;
    // 勾选笔记待办也会改变源文件。旧撤销栈只能用于完全相同的文件版本。
    const resume = previous?.path === path && previous.revision === note.revision ? previous.state : undefined;
    updateDraft({ path, baseline: note, text: note.text, editorKey: ++editorKey.current, resume });
    setSaveState('idle');
  }

  function updateEntries(entries: Entry[]) {
    const current = workspaceRef.current;
    // Batches can append children to a shared folder. The new root list is
    // the snapshot boundary, even when the descendants compare as equal.
    if (current && current.entries !== entries) updateWorkspace({ ...current, entries });
    const shortcuts = shortcutsRef.current;
    if (!shortcuts.favorites.length && !shortcuts.recent.length) return;
    const pending = new Set([...shortcuts.favorites, ...shortcuts.recent]);
    const collect = (items: Entry[]) => {
      for (const item of items) {
        if (!pending.size) break;
        if (item.children) collect(item.children);
        else if (pending.has(item.path)) pending.delete(item.path);
      }
    };
    collect(entries);
    if (!pending.size) return;
    const favorites = shortcuts.favorites.filter((item) => !pending.has(item));
    const recent = shortcuts.recent.filter((item) => !pending.has(item));
    if (favorites.length !== shortcuts.favorites.length || recent.length !== shortcuts.recent.length) {
      updateShortcuts({ favorites, recent });
    }
  }

  const refreshSequence=useRef(0);
  const jobId=workspace?.jobId;
  useEffect(()=>{
    if(!jobId)return;
    let alive=true,version=0,timer:number;
    async function poll(){
      let delay=200;
      try{
        const snap=await hostPlatform.library.background(jobId!,version);
        const current=workspaceRef.current;
        if(!alive||!snap||!current||current.jobId!==jobId)return;
        if(snap.entries){
          version=snap.job.version;
          if(snap.job.phase==='扫描目录')updateWorkspace({...current,entries:snap.entries});
          else updateEntries(snap.entries);
        }
        window.dispatchEvent(new CustomEvent('library-progress',{detail:snap.job}));
        if(snap.job.state!=='进行中')delay=1200;
      }catch{delay=2000}
      if(alive)timer=window.setTimeout(poll,delay);
    }
    void poll();
    return ()=>{alive=false;clearTimeout(timer)};
  },[jobId]);
  useEffect(()=>hostPlatform.library.onIndexChanged(root=>{
    if(workspaceRef.current?.root===root)void refreshIndex(root).catch(()=>{});
  }),[]);
  async function refreshIndex(root: string) {
    const seq=++refreshSequence.current;
    const next = await hostPlatform.library.indexState();
    if (seq!==refreshSequence.current || next.root !== root || workspaceRef.current?.root !== root) return;
    setIndex((old) => old?.root === root && old.revision === next.revision &&
      old.indexing === next.indexing && old.skipped === next.skipped && old.inboxTaskCount===next.inboxTaskCount && old.activeTaskCount === next.activeTaskCount ? old : next);
  }

  async function run(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    operation.current++;
    panes.editors.current.forEach(v=>lockEditor(v,true));
    lockEditor(view.current, true);
    setBusy(true);
    setMessage('');
    try {
      // 后台保存不锁住编辑器；手动保存、切库及文件操作先等正在写入的版本返回。
      if(auto.pending)await auto.settled();
      await action();
    } catch (error) {
      setMessage(describe(error));
    } finally {
      busyRef.current = false;
      panes.editors.current.forEach(v=>lockEditor(v,false));
      lockEditor(view.current, false);
      setBusy(false);
      if(queuedClose.current){
        const request=queuedClose.current;queuedClose.current=null;
        setTimeout(request,0);
      }
    }
  }

  async function save(all=true,automatic=false,explicit=false): Promise<boolean> {
    if(all && !await panes.save(undefined,undefined,false,explicit))return false;
    const current = draftRef.current;
    if (!current || current.text === current.baseline.text) return true;
    if (current.manualOnly && !explicit) {
      setMessage('已载入的内容尚未保存，请先用 Ctrl+S 确认，或另存副本。');
      return false;
    }
    if (current.conflict !== undefined) {
      setMessage('请先处理当前笔记的外部修改。');
      return false;
    }

    if(view.current?.composing || view.current?.contentDOM.dataset.composing==='true') {
      if(!automatic)setMessage('请先完成输入法选词。');
      return false;
    }
    const root=workspaceRef.current?.root;
    if(!root)return false;
    setSaveError('');
    setSaveState('saving');
    try {
      const result = await hostPlatform.vault.save(current.path, current.text, current.baseline.revision,root,automatic);
      const latest = draftRef.current;
      if (workspaceRef.current?.root!==root || !latest || latest.editorKey!==current.editorKey || latest.path!==current.path) return false;
      if (result.ok) {
        if(latest.text===current.text)auto.saved(String(current.editorKey),current.text);
        updateDraft({ ...latest, baseline: result.note, manualOnly:false, recovered:undefined, conflict:undefined });
        setSaveState('idle');
        if (workspaceRef.current) void refreshIndex(workspaceRef.current.root).catch(() => {});
        return latest.text === current.text;
      }
      updateDraft({ ...latest, conflict: result.current });
      setSaveState('idle');
      return false;
    } catch (error) {
      if(workspaceRef.current?.root!==root || draftRef.current?.editorKey!==current.editorKey)return false;
      setSaveState('error');
      setSaveError(saveReason(error));
      if(!automatic)setMessage(saveReason(error));
      return false;
    }
  }

  const [cardFocus,focusCard]=useState<{path:string;id:string}>();
  const [shareSource,sourceForShare]=useState<{path:string;selection?:string}>();
  const [taskSeed,seed]=useState<string>();
  function selectedText(){
    const editor=panes.active?panes.editors.current.get(panes.focusId):view.current;
    const path=panes.active?.path??draftRef.current?.path;
    if(!path||!editor||!/\.md$/i.test(path))return;
    const {from,to}=editor.state.selection.main;
    return {path,selection:to>from?editor.state.sliceDoc(from,to):undefined};
  }
  function beginShare(){sourceForShare(selectedText());utility('share')}
  function fromSelection(){
    const source=selectedText();
    if(!source?.selection?.trim()){setMessage('请先在笔记正文中选择内容。');return}
    const line=source.selection.trim().replace(/[\r\n]+/g,' ');
    const origin=panes.active?panes.editors.current.get(panes.focusId):view.current;
    const whole=origin?.state.doc.lineAt(origin.state.selection.main.from).text??line;
    if(/^\s*(?:[-*+]|\d+\.) \[[ xX]\]/.test(whole)&&!confirm('这段内容已是笔记待办。是否另外复制为独立任务？取消后保留原任务。')){origin?.focus();return}
    const link=confirm('在任务末尾附上来源笔记双链？')?' [['+source.path.slice(0,-3)+']]':'';
    const value=line.replace(/^[-*+] \[[ xX]\]\s*/,'')+link;
    if(value.length>500){setMessage('任务限 500 字，请缩短选区。');return}
    openTasks(null,true,value);
  }
  function utility(kind:'assets'|'review'|'share'){
    void run(async()=>{if(!await save())return;showTab({kind,id:kind},true);updateDraft(null)})
  }
  function openResource(path:string,line?:number,card?:string){
    focusCard(card?{path,id:card}:undefined);
    void open(path,line);
  }
  async function open(path: string, line?: number, expectedRevision?: string, newTab = false, navigating=false) {
    const previous=position();
    function track(){
      if(!navigating&&previous&&(previous.path!==path||(line&&line!==previous.line)))writeLocal(routesKey(),{prior:[...route().prior,previous].slice(-100),next:[]});
    }
    panes.jump.cancel();
    if(draftRef.current?.path!==path && panes.locate(path,line,expectedRevision)) return;
    const sourceRoot = workspaceRef.current?.root;
    panes.focus();
    function goToSource(revision: string) {
      track();
      if (expectedRevision !== undefined && expectedRevision !== revision) {
        setMessage('来源笔记已变化，已打开最新版本。');
        return;
      }
      if (line === undefined) return;
      setMode('即时预览');
      const target=draftRef.current;
      if(sourceRoot && sourceRoot===workspaceRef.current?.root && target?.path===path)
        panes.jump.request(sourceRoot,'',String(target.editorKey),path,line);
    }
    if (draftRef.current?.path === path) {
      goToSource(draftRef.current.baseline.revision);
      return;
    }
    await run(async () => {
      if (!(await save())) return;
      if(attachmentType(path)&&workspace){
        const o=assetSettings(workspace.root),kind=viewer(path);
        if(!restricted(path)&&((kind==='pdf'&&!o.pdf)||(['docx','xlsx'].includes(kind)&&!o.office)||(['csv','tsv','code'].includes(kind)&&!o.text))){
          await external(workspace.root,path);return;
        }
        if(kind!=='pdf'){showTab({id:'tab:'+crypto.randomUUID(),kind:'attachment',path},false);updateDraft(null);return}
      }
      if (/\.pdf$/i.test(path)) {showTab({id:'tab:'+crypto.randomUUID(),kind:'pdf',path},!newTab);updateDraft(null);return}
      if (/\.base$/iu.test(path)) {
        showTab({ id: 'tab:' + crypto.randomUUID(), kind: 'base', path }, !newTab);
        updateDraft(null);
        return;
      }
      const note = await hostPlatform.vault.read(path);
      if(sourceRoot!==workspaceRef.current?.root) return;
      if (!note) throw new Error('该笔记已移动或删除。');
      setDocument(path, note, !newTab);
      goToSource(note.revision);
    });
  }

  function addTab() {
    void run(async () => {
      if (!(await save())) return;
      showTab(newHome(), false);
      updateDraft(null);
    });
  }

  function activateTab(tab: WorkTab) {
    if (tabsRef.current.active === tab.id) return;
    if (tab.kind === 'document') {
      void open(tab.path);
      return;
    }
    void run(async () => {
      if (!(await save())) return;
      showTab(tab, false);
      updateDraft(null);
    });
  }

  const available=useMemo(()=>workspacePaths(visible),[visible]);
  const routesKey=()=> 'reading:'+workspaceRef.current?.root;
  function route(){
    const record=readLocal<Route>(routesKey(),{prior:[],next:[]});
    const stops=(a:Stop[])=>Array.isArray(a)?a.filter(i=>i&&typeof i.path==='string'&&Number.isInteger(i.line)).slice(-100):[];
    return {prior:stops(record.prior),next:stops(record.next)};
  }
  function position():Stop|undefined{
    const path=draftRef.current?.path,state=view.current?.state;
    return path?{path,line:state?state.doc.lineAt(state.selection.main.head).number:1}:undefined;
  }
  async function travel(dir:'prior'|'next'){
    if(!workspace||busyRef.current)return;
    const root=workspace.root;
    const {place,route:stack}=jump(route(),position(),dir,p=>available.has(p));
    if(!place){writeLocal(routesKey(),stack);setMessage('没有更多阅读记录。');return}
    await open(place.path,place.line,undefined,false,true);
    if(root===workspaceRef.current?.root&&(draftRef.current?.path===place.path||panes.owner(place.path)))writeLocal(routesKey(),stack);
  }
  useEffect(()=>{
    const location=(event:Event)=>{
      const {path,tool}=(event as CustomEvent).detail;
      if(!workspace||!available.has(path))return;
      if(tool==='locate'){showSide('files');setTimeout(()=>window.dispatchEvent(new CustomEvent('reveal-note',{detail:path})),50)}
      else if(['relative','reveal'].includes(tool))void run(async()=>{await hostPlatform.vault.fileTool(workspace.root,path,tool)});
    };
    const key=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.isComposing||!e.altKey||e.ctrlKey||e.shiftKey||e.metaKey||!['ArrowLeft','ArrowRight'].includes(e.key)||document.querySelector('[aria-modal=true]')||(e.target as Element)?.closest?.('input,select,textarea'))return;
      e.preventDefault();void travel(e.key==='ArrowLeft'?'prior':'next');
    };
    window.addEventListener('dt-location',location);window.addEventListener('keydown',key);
    return ()=>{window.removeEventListener('dt-location',location);window.removeEventListener('keydown',key)}
  },[workspace,available]);
  const closedKey = () => 'closed:'+workspaceRef.current?.root;
  const closed = () => readLocal<Closed[]>(closedKey(),[]).filter(t=>t && typeof t.path==='string' && Number.isInteger(t.index));
  const reopening = useRef(false);
  async function reopen(items?: Closed[]) {
    const library = workspaceRef.current;
    if (!library || busyRef.current || reopening.current) return;
    const stack = closed();
    const valid = validClosed(stack, workspacePaths(library.entries));
    const requested = items ?? valid.slice(0, 1);
    if (!requested.length) {
      setMessage(stack.length ? '最近关闭的文件已移动或删除。' : '没有可恢复的标签页。');
      return;
    }
    reopening.current = true;
    try {
      for (const request of requested) {
        if (workspaceRef.current?.root !== library.root || busyRef.current) break;
        const item = valid.find(t => t.path===request.path && t.group===request.group && t.index===request.index);
        if (!item || !stack.includes(item)) continue;
        if (!panes.locate(item.path)) {
          const previous = tabsRef.current.tabs;
          if (item.side && !previous.some(t=>'path' in t && t.path===item.path)) {
            await run(async()=>{ await panes.add(library.root,item.path,item.side!,item.index); });
            if (!panes.owner(item.path)) break;
          } else {
            await open(item.path,undefined,undefined,true);
            const {tabs,active}=tabsRef.current;
            const tab=tabs.find(t=>t.id===active);
            if (!tab || !('path' in tab) || tab.path!==item.path) break;
            if (!previous.includes(tab)) {
              const next=tabs.filter(t=>t!==tab);
              next.splice(Math.max(next.filter(t=>t.pinned).length,item.index),0,tab);
              applyTabs(next,active);
            }
          }
        }
        // 先确认本项已恢复。若中途遇到保存冲突或无法打开的文件，余下的记录仍可重试。
        if (workspaceRef.current?.root !== library.root) break;
        stack.splice(stack.indexOf(item),1);
        if (!writeLocal(closedKey(),stack)) {
          setMessage('标签已打开，最近关闭记录保存失败。');
          break;
        }
      }
    } finally {
      reopening.current = false;
    }
  }
  const tabHistory: TabHistory = {
    read: () => validClosed(closed(), available),
    reopen,
    get shortcut() { return bindings().reopen; },
  };

  function closePane(id:string,path:string,how='one'){
    void run(async()=>{
      const group=panes.current.current.groups.find(g=>g.id===id);
      const at=group?.pages.findIndex(p=>p.path===path)??-1;
      if(!group||at<0)return;
      const targets=group.pages.filter((p,i)=>!p.pinned && (how==='one'?i===at:how==='right'?i>at:how==='other'?i!==at:true));
      if(!targets.length)return;
      for(const page of targets)if(!await panes.save(id,page.path))return;
      if(targets.some(t=>{const latest=panes.page(id,t.path);return !latest||latest.key!==t.key||latest.text!==latest.baseline.text||latest.conflict}))return;
      const groupKey=crypto.randomUUID();
      const stack=targets.map(t=>({group:groupKey,path:t.path,index:group.pages.indexOf(t),side:group.side}));
      writeLocal(closedKey(),[...stack.reverse(),...closed()].slice(0,closedLimit));
      const kept=group.pages.filter(t=>!targets.includes(t));
      const adjacent=kept[Math.min(at,kept.length-1)];
      panes.mapPaths(name=>targets.some(t=>t.path===name)?null:name);
      if(adjacent&&targets.some(t=>t.path===group.active))panes.locate(adjacent.path);
    });
  }

  function closeTab(tab: WorkTab, how='one') {
    void run(async () => {
      const current = tabsRef.current;
      const position = current.tabs.findIndex((item) => item.id === tab.id);
      if(position<0 || (how==='one'&&tab.pinned))return;
      const remaining = current.tabs.filter((item,i) => item.pinned || (how==='right'? i<=position : how==='other'? i===position : how==='one'? i!==position : false));
      const batch=crypto.randomUUID();
      const dropped=current.tabs.flatMap((t,index)=>'path' in t && !remaining.includes(t)?[{path:t.path,index,group:batch}]:[]);
      const remember=()=>{if(dropped.length)writeLocal(closedKey(),[...dropped.reverse(),...closed()].slice(0,closedLimit))};
      if (remaining.some(t=>t.id===current.active)) {
        remember();
        applyTabs(remaining, current.active);
        return;
      }
      if (draftRef.current?.conflict!==undefined || !await save(false)) return;
      let target = (tab.kind === 'tasks' && remaining.find((item) => item.id === current.lastNoteTab)) ||
        remaining[Math.min(position, remaining.length - 1)];
      if (!target) target = newHome();
      if (target.kind === 'document') {
        const note = await hostPlatform.vault.read(target.path);
        if (note) acceptNote(target.path, note);
        else {
          remaining.splice(remaining.indexOf(target), 1);
          target = newHome();
          updateDraft(null);
          setMessage('目标标签中的文件已移动或删除。');
        }
      } else updateDraft(null);
      remember();
      showTab(target, false, remaining);
    });
  }

  function changeTaskView(next: TaskView) {
    taskPosition.current = { scroll: 0, limit: 0 };
    setTaskFilters(next);
  }

  function openTasks(filter: TaskDeadlineFilter | null = null, quickAdd = false, initial?:string) {
    void run(async () => {
      if (!(await save())) return;
      const editor = view.current;
      const note = draftRef.current;
      if (editor && note) {
        notePosition.current = { path: note.path, revision: note.baseline.revision, state: captureEditor(editor) };
      }
      if (filter) changeTaskView(taskView({ filter }));
      if (quickAdd){seed(initial);setQuickAddRequested((count) => count + 1)}
      setCreateAs(null);
      showTab({ id: 'tasks', kind: 'tasks' }, false);
      updateDraft(null);
    });
  }

  function returnToNotes() {
    const taskTab = tabsRef.current.tabs.find((tab) => tab.kind === 'tasks');
    if (taskTab) closeTab(taskTab);
  }

  async function saveTaskReminder(settings: TaskReminderSettings) {
    let saved = false;
    await run(async () => {
      const root = workspaceRef.current?.root;
      if (!root) return;
      const state = await hostPlatform.reminders.setTaskReminder(root, settings);
      if (workspaceRef.current?.root !== root) return;
      setTaskReminder(state);
      saved = true;
    });
    return saved;
  }

  function dismissTaskReminder() {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || taskReminder?.root !== root || !taskReminder.summary) return;
      const state = await hostPlatform.reminders.dismissTaskReminder(root, taskReminder.summary.date);
      if (workspaceRef.current?.root === root) setTaskReminder(state);
    });
  }

  function openProperties() {
    void run(async () => {
      if (!(await save())) return;
      showTab({ id: 'properties', kind: 'properties' }, true);
      updateDraft(null);
    });
  }

  function openBrokenLinks() {
    void run(async () => {
      if (!(await save())) return;
      showTab({ id: 'broken-links', kind: 'broken-links' }, true);
      updateDraft(null);
    });
  }

  async function saveProperty(change: Omit<NotePropertyChange, 'root'>, root: string, tabId: string) {
    let applied: boolean | null = null;
    await run(async () => {
      if (workspaceRef.current?.root !== root || tabsRef.current.active !== tabId) return;
      applied = await hostPlatform.knowledge.setNoteProperty({ ...change, root });
      await refreshIndex(root);
    });
    return applied;
  }

  async function updateTask(task: TaskItem, completed: boolean) {
    let saved=false;
    await run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || tabsRef.current.active !== 'tasks') return;
      const { path, revision, offset } = task;
      const applied = await hostPlatform.tasks.setTask({ root, path, revision, offset, completed });
      saved=applied;
      if (!applied) setMessage('来源笔记已变化，任务列表已刷新，请重新确认。');
      await refreshIndex(root);
    });
    return saved;
  }

  async function taskMutation(action: (root: string) => Promise<boolean>) {
    let applied = false;
    await run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || tabsRef.current.active !== 'tasks') return;
      applied = await action(root);
      if (!applied) setMessage('任务或收件箱已发生变化，请刷新列表后重试。');
      await refreshIndex(root);
    });
    return applied;
  }

  function createInboxTask(task: TaskDraft) {
    return taskMutation((root) => hostPlatform.tasks.createInboxTask(root, task));
  }

  function editInboxTask(task: TaskItem, draft: TaskDraft) {
    return taskMutation((root) => hostPlatform.tasks.editTask({ root, path: task.path, revision: task.revision,
      offset: task.offset, ...draft }));
  }

  function deleteInboxTask(task: TaskItem) {
    return taskMutation((root) => hostPlatform.tasks.deleteInboxTask({ root, path: task.path, revision: task.revision, offset: task.offset }));
  }

  function moveInboxTask(task: TaskItem, destination: TaskInboxDestination) {
    return taskMutation((root) => hostPlatform.tasks.moveInboxTask({ root, path: task.path, revision: task.revision,
      offset: task.offset, ...destination }));
  }

  async function clearInboxCompleted(revision: string,file:string) {
    let result = { ok: false, removed: 0 };
    await run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || tabsRef.current.active !== 'tasks') return;
      result = await hostPlatform.tasks.clearInboxCompleted(root, revision,file);
      if (!result.ok) setMessage('任务收件箱已发生变化，请刷新列表后重试。');
      updateEntries(await hostPlatform.vault.list());
      await refreshIndex(root);
    });
    return result;
  }

  function openGraph() {
    void run(async () => {
      if (!(await save())) return;
      const activeTab = tabsRef.current.tabs.find((item) => item.id === tabsRef.current.active);
      const path = draftRef.current?.path;
      const focus = path && !isCanvas(path) ? path : activeTab?.kind === 'graph' ? activeTab.focus : null;
      showTab({ id: 'graph', kind: 'graph', focus }, true);
      updateDraft(null);
    });
  }

  function daily() {
    const today = 'Daily/' + expandTemplate('{{date}}', '') + '.md';
    if (choices.some((item) => item.path.toLowerCase() === today.toLowerCase()) || !templates.length) {
      void run(async () => {
        if (!(await save())) return;
        const item = await hostPlatform.vault.today();
        if (draftRef.current?.path !== item.path) setDocument(item.path, item.note);
        updateEntries(await hostPlatform.vault.list());
      });
      return;
    }
    showCreate('daily');
  }

  function commitTheme(next: Theme) {
    applyTheme(next);
    setTheme(next);
    void themeWriter.save(next).catch(() => setMessage('本次主题切换未保存，重启后将恢复原主题。请检查配置目录后重试。'));
  }

  useEffect(() => {
    if (settings || !followSystem) return;
    const media = matchMedia('(prefers-color-scheme: light)');
    const sync = () => commitTheme(media.matches ? 'light' : 'dark');
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [settings, followSystem]);

  function selectTheme(choice: ThemeChoice) {
    if (!writeLocal('appearance', { ...currentLayout(), system: choice === 'system' })) {
      setMessage('无法保存主题偏好，请检查本机存储。');
      return;
    }
    if (choice !== 'system') commitTheme(choice);
  }

  function showSide(side: 'files' | 'tags' | 'shortcuts') {
    if (tabsRef.current.active === 'tasks') {
      setTaskSidebar(true);
    } else {
      setLeftView(side);
      setPanels((old) => ({ ...old, left: true }));
    }
  }

  function refreshGit() {
    void run(async () => {
      setGitNotice('');
      try { setGitState(await hostPlatform.sync.gitState()); }
      catch (error) { setGitNotice(describe(error)); }
    });
  }

  function gitAction(action: GitAction, value?: string) {
    void run(async () => {
      if (!(await save())) return;
      setGitNotice('正在执行 Git 操作…');
      try {
        const state=await hostPlatform.sync.gitAct(action,value);setGitState(state);
        const notice=state.syncMessage||'操作完成。';
        if(action==='sync')writeLocal('last-sync:'+workspaceRef.current?.root,new Date().toLocaleString()+' · '+notice);
        setGitNotice(notice);
      } catch (error) {
        setGitNotice(describe(error));
        if(action==='sync')writeLocal('last-sync:'+workspaceRef.current?.root,new Date().toLocaleString()+' · '+describe(error));
        setGitState(await hostPlatform.sync.gitState().catch(() => null));
      }
      updateEntries(await hostPlatform.vault.list());
    });
  }

  function openGitConflict(path: string) {
    const current = draftRef.current;
    const group = gitState?.conflictGroups.find((item) => item.paths.includes(path));
    if (current && group?.paths.includes(current.path) && current.text !== current.baseline.text) {
      setMessage('当前编辑器还有未保存内容，请先保存或处理后再解决 Git 冲突。');
      return;
    }
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root) throw new Error('请先打开笔记库。');
      if(!await panes.save())return;
      setGitConflict(await hostPlatform.sync.gitConflict(root, path));
    });
  }

  function resolveGitConflict(text: string | null, targetPath: string | null,bothPath?:string) {
    const conflict = gitConflict;
    const root = workspaceRef.current?.root;
    if (!conflict || !root) return;
    void run(async () => {
      setGitNotice('正在保存合并结果并暂存冲突组…');
      const result = await hostPlatform.sync.gitResolveConflict(root, {
        path: conflict.path,bothPath,confirmDelete:text===null,
        fingerprint: conflict.fingerprint,
        targetPath,
        revisions: Object.fromEntries(conflict.paths.map((item) => [item, conflict.current[item]?.revision ?? null])),
        text,
      });
      const activeTab = tabsRef.current.tabs.find((tab) => tab.id === tabsRef.current.active);
      const activeAffected = ((activeTab?.kind === 'document'||activeTab?.kind==='base') && conflict.paths.includes(activeTab.path)) ||
        conflict.paths.includes(draftRef.current?.path ?? '');
      const retained = tabsRef.current.tabs.filter((tab) => !('path' in tab && conflict.paths.includes(tab.path)));
      if(activeAffected && result.note && targetPath && /\.base$/i.test(targetPath)){
        const tab:WorkTab={kind:'base',id:'tab:'+crypto.randomUUID(),path:targetPath};applyTabs([...retained,tab],tab.id);updateDraft(null);
      }else if (activeAffected && result.note && targetPath) {
        const tab = { id: 'tab:' + crypto.randomUUID(), kind: 'document' as const, path: targetPath };
        applyTabs([...retained.filter((item) => item.id !== tab.id), tab], tab.id);
        acceptNote(targetPath, result.note);
      } else if (activeAffected) {
        const home = newHome();
        applyTabs([...retained, home], home.id);
        updateDraft(null);
      } else if (!retained.some((tab) => tab.id === tabsRef.current.active)) {
        const next = retained[0] ?? newHome();
        applyTabs([...retained.filter((tab) => tab.id !== next.id), next], next.id);
      } else {
        applyTabs(retained, tabsRef.current.active);
      }
      setGitConflict(null);
      setGitState(result.state);
      setGitNotice('合并结果已保存，并已暂存冲突组。');
      updateEntries(await hostPlatform.vault.list());
      void refreshIndex(root).catch(() => {});
    });
  }

  async function rememberWorkspace() {
    const root = workspaceRef.current?.root;
    if (!root) return true;
    try {
      await hostPlatform.workspace.saveSession(root, { ...tabsRef.current, ...layoutRef.current, ...shortcutsRef.current });
      return true;
    } catch (error) {
      console.warn('无法记录笔记库布局', describe(error));
      return false;
    }
  }

  async function restoreWorkspace(next: Workspace, source: 'startup' | 'vault' | SavedPanes = 'vault') {
    const session = next.session;
    const named = typeof source === 'object';
    const prefs = restorePreferences(readLocal('workspaceRestore', defaultRestore));
    const useLayout = named || prefs.layout;
    const useTabs = source !== 'startup' || prefs.tabs;
    const stored = named ? source : savedPanes(next.root);
    const groups = Array.isArray(stored.groups) ? stored.groups : [];
    if (workspaceRef.current?.root !== next.root){setTaskReminder(null);sourceForShare(undefined);seed(undefined)}
    setRailCollapsed(useLayout && (session?.railCollapsed ?? false));
    override({rail:false,right:false});
    setTaskSidebar(!useLayout || (session?.taskSidebar ?? true));
    setQuickAddRequested(0);
    changeTaskView(session?.taskView ?? inboxView());
    notePosition.current = null;
    tabsRef.current.lastNoteTab = useTabs ? session?.lastNoteTab ?? null : null;
    updateShortcuts({ favorites: session?.favorites ?? [], recent: session?.recent ?? [] }, false);
    const restored = !useTabs ? [] : useLayout ? [...(session?.tabs ?? [])] :
      mergePaneTabs(session?.tabs ?? [],groups,workspacePaths(next.entries));
    for (const tab of restored) {
      if (tab.kind === 'home') nextTab.current = Math.max(nextTab.current, Number(tab.id.slice(5)));
    }
    let selected = restored.find((tab) => tab.id === session?.active) ?? restored[0];
    let note: Note | null = null;
    while (selected?.kind === 'document') {
      const path = selected.path;
      note = await hostPlatform.vault.read(path).catch(() => null);
      if (note) break;
      // 文件可能在枚举后、读取前被移动，依次尝试剩余标签。
      restored.splice(restored.indexOf(selected), 1);
      selected = restored[0];
    }
    if (!selected) {
      selected = newHome();
      restored.push(selected);
    }

    setMode(session?.mode ?? '即时预览');
    setPanels(useLayout && session?.panels ? session.panels : { left:true, right:true });
    applyTabs(restored, selected.id);
    if (selected.kind === 'document' && note) acceptNote(selected.path, note);
    else updateDraft(null);
    updateWorkspace(next);
    await panes.restore(next, useLayout ? {...stored,groups:useTabs ? groups : []} :
      { root:next.root, groups:[], reverse:false, ratio:50 });
    deferRecovery(false);
    showRecovery(false);
    await refreshDrafts(next.root);
    void refreshIndex(next.root).catch(() => {});
  }

  async function refreshDrafts(root:string) {
    try {
      const result=await hostPlatform.history.listDrafts(root);
      if(workspaceRef.current?.root!==root)return;
      const active=auto.liveIds();
      setRecovery({...result,items:result.items.filter(item=>!active.has(item.documentId))});
    } catch(error) {
      if(workspaceRef.current?.root===root)setRecovery({items:[],damaged:0,notice:'无法读取草稿目录。'+describe(error)});
    }
  }

  function manageDrafts() {
    const root=workspaceRef.current?.root;
    if(root)void run(async()=>{await refreshDrafts(root);showRecovery(true)});
  }

  async function applyRecovery(items:DraftInfo[], action:DraftAction|'load', comparedRevision?:string) {
    const root=workspaceRef.current?.root;
    if(!root || busyRef.current || !items.length)throw Error('请稍后重试。');
    let rows:DraftRow[]=[];
    await run(async()=>{
      rows=await recoverBatch(items,async item=>{
          if(workspaceRef.current?.root!==root || auto.liveIds().has(item.documentId))throw Error('工作区或草稿已变化。');
          const current=draftRef.current;
          const peer=panes.owner(item.path)?.pages.find(p=>p.path===item.path);
          if((action==='load'||action==='restore') &&
            ((current?.path===item.path && (current.text!==current.baseline.text || current.conflict!==undefined)) ||
            (peer && (peer.text!==peer.baseline.text || peer.conflict))))throw Error('该文件已有编辑内容，请先处理当前修改。');
          if(action==='load'){
            const {disk,draft:stored}=await hostPlatform.history.readDraft(root,item);
            if(!disk || stored.trash || stored.receipt || disk.revision!==comparedRevision)throw Error('磁盘版本已变化，请重新比较或另存副本。');
            if(disk.text===stored.content)throw Error('草稿与磁盘一致，可直接放弃这条草稿。');
            const selection={anchor:stored.anchor,head:stored.cursor};
            const recovered={documentId:item.documentId,sequence:item.sequence};
            if(peer && current?.path!==item.path) {
              panes.update(peer,{key:crypto.randomUUID(),text:stored.content,baseline:disk,selection,recovered,
                mode:'即时预览',error:undefined,conflict:false,manualOnly:true},true);
              panes.locate(item.path);
            } else {
              if(current && current.text!==current.baseline.text)throw Error('请先保存当前编辑器中的笔记。');
              setDocument(item.path,disk);
              updateDraft({path:item.path,text:stored.content,baseline:disk,editorKey:++editorKey.current,
                selection,recovered,manualOnly:true});
              setMode('即时预览');
              panes.focus();
            }
            setRecovery(old=>({...old,items:old.items.filter(d=>d.documentId!==item.documentId)}));
            showRecovery(false);configure(false);
            return {target:item.path,status:'done'};
          }
          const outcome=await hostPlatform.history.resolveDraft(root,item,action);
          if(action==='restore' && current?.path===outcome.target && outcome.status!=='review') {
            // 文件写入已经成功。刷新失败单独提示，不把它变成可再次写入的失败。
            try {
              const disk=await hostPlatform.vault.read(outcome.target);
              if(disk && workspaceRef.current?.root===root && draftRef.current?.editorKey===current.editorKey)
                acceptNote(outcome.target,disk);
            }catch{setMessage('已写入，无法刷新当前编辑器，请重新打开文件。')}
          }
          return outcome;
      });
      if(action!=='load' && workspaceRef.current?.root===root) {
        await refreshDrafts(root);
        if(rows.some(r=>r.status==='done'||r.status==='cleanup') && (action==='restore'||action==='copy')){
          await refreshFiles(root).catch(()=>{});
          await panes.refresh().catch(()=>{});
        }
      }
    });
    if(action==='load' && rows[0]?.status!=='done')throw Error(rows[0]?.reason||'载入失败，请重试。');
    return rows;
  }

  async function allowCloseWithLayout(discard=false) {
    if(!await panes.save())return;
    if(discard && draftRef.current)auto.forget(String(draftRef.current.editorKey));
    await auto.settled();
    if(!discard&&!await sync.beforeExit.current())return;
    await rememberWorkspace();
    await themeWriter.flush();
    hostPlatform.shell.allowClose();
  }

  const [cloneURL, setCloneURL]=useState<string>();
  const [newLibrary, nameLibrary]=useState<{name:string;sample:boolean}>();
  const [networkPage,setNetworkPage]=useState(false);
  const [indexPage,setIndexPage]=useState(false);
  useEffect(()=>{if(!settings){setIndexPage(false);setNetworkPage(false)}},[settings]);
  function closeLibrary(remove:boolean){
    const current=workspaceRef.current;
    if(!current?.jobId)return;
    void run(async()=>{
      if(!await save())return;
      if(!await rememberWorkspace())throw Error('工作区保存失败，已保留当前笔记库。');
      await hostPlatform.workspace.closeLibrary(current.jobId!,remove);
      workspaceRef.current=null;
      await themeWriter.flush();
      window.dispatchEvent(new Event('library-closed'));
    });
  }
  const [filePending,wakeFile]=useState(false);
  const [pendingPath,setPendingPath]=useState<{root:string;path:string}|null>(null);
  useEffect(()=>onFileRequest(()=>wakeFile(true)),[]);
  useEffect(()=>{
    if(busy||busyRef.current)return;
    if(pendingPath){
      setPendingPath(null);
      if(workspace?.root===pendingPath.root)void open(pendingPath.path,undefined,undefined,true);
      return;
    }
    if(filePending){
      wakeFile(false);
      chooseVault(undefined,undefined,undefined,false,true);
    }
  },[filePending,pendingPath,busy,workspace?.root]);


  function chooseVault(target?:string,remote?:string,create?:{name:string;sample:boolean},setup=false,associated=false) {
    void run(async () => {
      if (!(await save())) return;
      const layoutSaved = await rememberWorkspace();
      setMessage('正在打开笔记库…');
      const file=associated?await takeFileRequest():null;
      if(file)setPendingPath({root:file.root,path:file.path});
      if(associated&&await hasFileRequest())wakeFile(true);
      const next=associated?file?.workspace:remote?await hostPlatform.sync.cloneVault(remote):target?await hostPlatform.workspace.openRecent(target):await hostPlatform.workspace.choose(create);
      setMessage('');
      if (next) {setCloneURL(undefined);nameLibrary(undefined);setFileAction(null);setCreateAs(null);}
      if (!layoutSaved) setMessage('上一个笔记库的工作区布局未保存。');
      if (!next) return;
      updateDraft(null);
      setSaveState('idle');
      setSearchTag(null);
      setIndex(null);
      setGraph(null);
      setGitState(null);
      setGitNotice('');
      setGitDiff(null);
      setGitHistory(null);
      setHistoryVersion(null);
      setLeftView('files');
      setBacklinks([]);
      await restoreWorkspace(next);
      selectRemote(false);configure(false);startSyncPage(undefined);
      if(setup){startSyncPage('同步');configure(true)}
    });
  }

  function showVersions(file=draftRef.current?.path){
    if(!file)return;
    window.focus();versionFor(file);historyVisible(true);
  }

  function showGitHistory(file=draftRef.current?.path) {
    if(file!==draftRef.current?.path)window.focus();
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || !file || isCanvas(file)) return;
      const history = await hostPlatform.sync.gitHistory(root, file);
      setHistoryVersion(null);
      setGitHistory({ file, history });
    });
  }

  function compareGitHistory(commit: string) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || !gitHistory) return;
      setHistoryVersion(null);
      setHistoryVersion(await hostPlatform.sync.gitHistoryVersion(root, gitHistory.file, commit));
    });
  }

  function loadGitHistory() {
    void run(async () => {
      const aux=gitHistory&&gitHistory.file!==draftRef.current?.path?panes.owner(gitHistory.file)?.pages.find(t=>t.path===gitHistory.file):undefined;
      const current = aux??draftRef.current;
      if (!current || current.path !== gitHistory?.file || !historyVersion) return;
      if ((aux?aux.conflict:draftRef.current?.conflict!==undefined) || current.text !== current.baseline.text) {
        throw new Error('请先处理当前笔记的未保存内容或外部修改。');
      }
      const disk = await hostPlatform.vault.read(current.path);
      if (!disk || disk.revision !== historyVersion.current.revision) {
        throw new Error('磁盘上的笔记自比较后已变化，请重新比较。');
      }
      if(aux){
        panes.update(aux,{baseline:disk,text:historyVersion.text,manualOnly:true,recovered:undefined,selection:undefined,key:crypto.randomUUID(),mode:'即时预览',error:undefined});
        panes.locate(aux.path);
      }else{
        updateDraft({ ...draftRef.current!, baseline: disk, text: historyVersion.text, manualOnly:true, recovered:undefined, selection:undefined, resume:undefined, editorKey: ++editorKey.current });
        setSaveState('idle');
        if (mode === '阅读') setMode('即时预览');
      }
      setGitHistory(null);
      setHistoryVersion(null);
    });
  }

  function showCreate(kind: CreateKind | 'copy' | 'daily', folder = '') {
    if (busyRef.current) return;
    setMessage('');
    setFileAction(null);
    if (kind !== 'daily' && kind !== 'copy') {
      setLeftView('files');
      setPanels(old => ({...old,left:true}));
    }
    setName(kind === 'copy' && draftRef.current ? titleFor(draftRef.current.path) + '（副本）' : '');
    const preferred=folder.toLowerCase()==='templates'?'':readLocal('template:'+kind+':'+workspaceRef.current?.root,'');
    if(preferred&&!noteChoices(workspaceRef.current?.entries??[]).some(n=>n.path===preferred)){
      setMessage('默认模板已失效，可选择空白或其他模板。');setTemplate('');
    }else setTemplate(preferred);
    setCreateFolder(folder);
    setCreateAs(kind);
  }

  function createNote() {
    if (createAs === 'folder') { addFolder(createFolder,name);return; }
    if (!createAs || (createAs !== 'daily' && !name.trim())) return;
    void run(async () => {
      if (createAs !== 'copy' && !(await save())) return;
      const original = draftRef.current;
      const text = createAs === 'copy' ? original?.text : undefined;
      if (createAs === 'base') {
        const root = workspaceRef.current?.root;
        if (!root) return;
        const { path } = await hostPlatform.bases.createBase(root, name, createFolder);
        showTab({ id: 'tab:' + crypto.randomUUID(), kind: 'base', path }, true);
        updateDraft(null);
      } else {
        const created = createAs === 'daily' ? await hostPlatform.vault.today(template || undefined)
          : createAs === 'canvas' || (createAs === 'copy' && original && isCanvas(original.path))
            ? await hostPlatform.vault.createCanvas(name, text, createFolder)
            : await hostPlatform.vault.create(name, text, createAs === 'new' ? template : undefined, createFolder);
        if(createAs==='copy' && original)auto.forget(String(original.editorKey));
        setDocument(created.path, created.note);
        setMode('即时预览');
      }
      setCreateAs(null);
      updateEntries(await hostPlatform.vault.list());
      if (workspaceRef.current) void refreshIndex(workspaceRef.current.root).catch(() => {});
    });
  }

  function chooseFileAction(action: FileAction | null) {
    if (busyRef.current) return;
    setMessage('');
    if(action) setCreateAs(null);
    setFileAction(action);
  }

  function refreshFiles(root: string) {
    void refreshIndex(root).catch(() => {});
    return hostPlatform.vault.list().then(updateEntries);
  }

  async function saveBeforeFileChange() {
    if (draftRef.current?.conflict !== undefined) {
      setMessage('请先处理当前笔记的外部修改。');
      return false;
    }
    return save();
  }

  function moveFile(input: MoveRequest | MovePreview) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || !(await saveBeforeFileChange())) return;
      const preview = 'token' in input ? input : await hostPlatform.vault.previewMove(root, input);
      // 没有引用变动或警告时直接完成，落盘前主进程仍会复核预览和文件指纹。
      if (!('token' in input) && (preview.changes.length || preview.warnings.length)) {
        setFileAction({ kind: 'preview', preview });
        return;
      }
      const { from, to, affected } = await hostPlatform.vault.move(root, preview.token);
      await refreshDrafts(root);
      panes.moved(from,to);
      const current = tabsRef.current;
      const map = (file: string) => under(file, from) ? to + file.slice(from.length) : file;
      writeLocal(closedKey(),closed().map(t=>({...t,path:map(t.path)})));
      const old=route(),remap=(t:Stop)=>({...t,path:map(t.path)});
      writeLocal(routesKey(),{prior:old.prior.map(remap),next:old.next.map(remap)});
      const savedShortcuts = shortcutsRef.current;
      updateShortcuts({
        favorites: savedShortcuts.favorites.map(map),
        recent: savedShortcuts.recent.map(map),
      });
      const next = current.tabs.map((tab): WorkTab => {
        if ('path' in tab && under(tab.path, from)) {
          const path = map(tab.path);
          return { ...tab, path, id: tab.id.startsWith('tab:') ? tab.id : 'tab:'+crypto.randomUUID() };
        }
        return tab.kind === 'graph' && tab.focus ? { ...tab, focus: map(tab.focus) } : tab;
      });
      const activeTab = next[current.tabs.findIndex((tab) => tab.id === current.active)];
      applyTabs(next, activeTab.id);
      setFileAction(null);
      const draft = draftRef.current;
      if (draft && (under(draft.path, from) || affected.includes(draft.path))) {
        const nextPath = map(draft.path);
        const note = await hostPlatform.vault.read(nextPath);
        if (note) acceptNote(nextPath, note);
        else updateDraft(null);
      }
      if (activeTab.kind === 'graph') setGraph(await hostPlatform.knowledge.graph());
      await refreshFiles(root);
    });
  }

  function trashFile(file: string) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || !(await saveBeforeFileChange())) return;
      await hostPlatform.vault.trash(root, file);
      await refreshDrafts(root);
      panes.removed(file);
      const savedShortcuts = shortcutsRef.current;
      updateShortcuts({
        favorites: savedShortcuts.favorites.filter((item) => !under(item, file)),
        recent: savedShortcuts.recent.filter((item) => !under(item, file)),
      });
      const current = tabsRef.current;
      const next = current.tabs.filter((tab) => !('path' in tab) || !under(tab.path, file));
      if (!next.some((tab) => tab.id === current.active)) {
        const home = newHome();
        next.push(home);
        applyTabs(next, home.id);
        updateDraft(null);
      } else applyTabs(next, current.active);
      setFileAction(null);
      await refreshFiles(root);
    });
  }

  function showTrash() {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (root) setFileAction({ kind: 'trash', root, items: await hostPlatform.vault.listTrash(root) });
    });
  }

  function purgeFile(item: TrashItem) {
    if (fileAction?.kind !== 'trash' || fileAction.confirmId !== item.id) return;
    const { root, items } = fileAction;
    void run(async () => {
      if (workspaceRef.current?.root !== root) throw new Error('笔记库已切换，请重新打开回收站。');
      let remaining = items;
      try {
        await hostPlatform.vault.purgeTrash(root, item);
        remaining = items.filter(entry => entry.id !== item.id);
      } finally {
        // 刷新时保留同一个列表组件。记录被其他窗口恢复或移除后也不再保留旧确认。
        const latest = await hostPlatform.vault.listTrash(root).catch(() => remaining);
        if (workspaceRef.current?.root === root) setFileAction({ kind: 'trash', root, items: latest });
      }
    });
  }

  function restoreFile(id: string, alternate?: string) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root) return;
      await hostPlatform.vault.restoreTrash(root, id, alternate);
      await refreshDrafts(root);
      setFileAction({ kind: 'trash', root, items: await hostPlatform.vault.listTrash(root) });
      await refreshFiles(root);
    });
  }

  function addFolder(parent: string, name: string) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root) return;
      await hostPlatform.vault.createFolder(root, parent, name);
      setCreateAs(null);
      setFileAction(null);
      await refreshFiles(root);
    });
  }

  function addAttachments(files: File[], editor: EditorView, dropPosition?: number) {
    const group = panes.current.current.groups.find(g => panes.editors.current.get(g.id) === editor);
    const draft = editor === view.current ? draftRef.current : group?.pages.find(p => p.path === group.active);
    const root = workspaceRef.current?.root;
    if (!root || !draft || isCanvas(draft.path)) return;
    const { from, to } = dropPosition === undefined
      ? editor.state.selection.main : { from: dropPosition, to: dropPosition };
    void run(async () => {
      const issues=errors(files,assetSettings(root));if(issues.length)throw Error(issues.join('\n'));
      const base=editor.state.doc;
      if(readLocal('compress:'+root,false)){
        const selected:File[]=[];
        for(const f of files){if(f.size>12*1024**2){selected.push(f);continue}const result=await compressChoice(f,editor.dom.ownerDocument);if(!result)return;selected.push(result)}
        files=selected;
      }
      if(editor.state.doc!==base||!editor.dom.isConnected)throw Error('原文已变化，请重新粘贴');
      const attachments=await sendFiles(root,draft.path,files);
      if(!attachments.length){setMessage('已跳过全部附件');return}
      if(editor.state.doc!==base||!editor.dom.isConnected)throw Error('附件已导入，原文已变化，请从附件管理核对');
      const links = attachments.map(({ path, label, image }) =>
        (image ? '!' : '') + '[' + label.replace(/[[\]\\]/g, '\\$&') + '](' + path + ')');
      const insert = editor.state.toText(links.join(editor.state.lineBreak));
      editor.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length },
        scrollIntoView: true, userEvent: 'input.paste' });
      editor.focus();
      await refreshFiles(root);
    });
  }

  useEffect(() => {
    performance.mark('dotmorn:shell');
    // Restoration in Rust has already started. Fetch both results in parallel,
    // but install the save policy before opening the restored editor.
    const savePolicy = hostPlatform.history.getSaveSettings().then(setSaveOptions).catch(error=>{
      setSaveOptions({...defaultSaves,automatic:false});
      setMessage(describe(error));
    });
    Promise.all([savePolicy,hostPlatform.workspace.restore()]).then(([,next]) => {
      if(next) return restoreWorkspace(next,'startup');
    }).catch((error) => setMessage(describe(error))).finally(() => {
      busyRef.current = false;
      lockEditor(view.current, false);
      setBusy(false);
      performance.mark('dotmorn:restored');
      const pending=queuedClose.current;queuedClose.current=null;pending?.();
    });

    let checking = false;
    let cancelled = false;
    // 轮询可同时覆盖普通编辑器直接写入和通过临时文件替换原文件两种行为。
    const refreshDisk = async (force=false) => {
      const library = workspaceRef.current;
      if (!library || checking || busyRef.current || auto.pending) return;
      checking = true;
      try {
        const current = draftRef.current;
        const startedAt = operation.current;
        const sweep=force&&!library.jobId;
        if(force&&library.jobId)void hostPlatform.library.background(library.jobId,Number.MAX_SAFE_INTEGER,'唤醒').catch(()=>{});
        const [entries, note] = await Promise.all([
          sweep?hostPlatform.vault.list():Promise.resolve(null),
          current ? hostPlatform.vault.read(current.path) : Promise.resolve(null),
        ]);
        if (cancelled || busyRef.current || operation.current !== startedAt || workspaceRef.current?.root !== library.root) return;
        if(entries)updateEntries(entries);
        void panes.refresh();
        void refreshIndex(library.root).catch(() => {});
        const latest = draftRef.current;
        if (!current || !latest || latest.path !== current.path ||
            latest.editorKey !== current.editorKey || latest.baseline !== current.baseline) return;
        if (note?.revision === latest.baseline.revision) {
          if (latest.conflict !== undefined) updateDraft({ ...latest, conflict: undefined });
          return;
        }
        if (note && latest.text === latest.baseline.text && latest.conflict === undefined) {
          acceptNote(latest.path, note);
          return;
        }
        if (note?.revision !== latest.conflict?.revision || latest.conflict === undefined) {
          updateDraft({ ...latest, conflict: note });
        }
      } catch (error) {
        if (!cancelled && !busyRef.current && workspaceRef.current?.root === library.root) {
          setMessage(describe(error));
        }
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(()=>void refreshDisk(),1700);
    const resume=hostPlatform.shell.onSystemResume(()=>{void auto.settled().then(()=>{if(!cancelled)void refreshDisk(true)})});
    const requestClose=()=>{
      if(cancelled)return;
      if(busyRef.current){queuedClose.current=requestClose;return}
      if(view.current?.composing||view.current?.contentDOM.dataset.composing==='true'){
        setMessage('请先完成输入法选词，再关闭窗口。');return;
      }
      const current=draftRef.current;
      if(!current || current.text===current.baseline.text)void run(allowCloseWithLayout);
      else setClosePrompt(true);
    };
    const unlisten=hostPlatform.shell.onCloseRequested(requestClose);
    return () => {cancelled=true;clearInterval(timer);unlisten();resume()};
  }, []);

  // 独立窗口使用自己的 DOM。每个窗口仅绑定一次，命令读取事件发生时的活动标签。
  const windowIds=panes.layout.groups.map(g=>g.id).join('|');
  useEffect(()=>{
    const bind=(win:Window,windowId='')=>{
      const keyboard=(event:KeyboardEvent)=>{
        if(event.isComposing || event.defaultPrevented || !(event.ctrlKey||event.metaKey||event.altKey))return;
        const target=event.target as Element|null;
        if(target?.closest?.('.file-context-menu,.file-rename,.new-entry,[role="menu"],[aria-modal="true"]'))return;
        const key=command(event,!windowId&&tabsRef.current.active==='tasks');
        if(!key)return;
        if(document.querySelector('[aria-modal="true"]')||win.document.querySelector('[role="menu"]:not([popover]), [role="menu"]:popover-open')){if(key==='w')event.preventDefault();return}
        if(target?.closest?.('input,select,textarea')&&key!=='s'&&key!=='w')return;
        event.preventDefault();
        if(busyRef.current || event.repeat)return;
        const id=windowId || (panes.focused.current==='split'&&tabsRef.current.active!=='tasks'?'split':'');
        const page=id?panes.page(id):undefined;
        if(windowId && !page)return;
        if(key===','){window.focus();configure(true);return}
        if(!workspaceRef.current)return;
        if(key==='w'){
          if(page){closePane(id,page.path);return}
          const tab=tabsRef.current.tabs.find(t=>t.id===tabsRef.current.active);
          if(tab)closeTab(tab);
        }else if(key==='s'){
          void run(async()=>{if(page&&page.path!==draftRef.current?.path)await panes.save(id,page.path,false,true);else await save(false,false,true)});
        }else{
          if(windowId)window.focus();
          if(key==='o'||key==='p')setSearchTag('');
          else if(key==='task')setQuickAddRequested(n=>n+1);
          else if(key==='n')showCreate('new');
          else if(key==='reopen')void reopen();
          else if(key==='t'){panes.focus();addTab()}
        }
      };
      win.addEventListener('keydown',keyboard,true);
      return ()=>win.removeEventListener('keydown',keyboard,true);
    };
    const unbind=[bind(window),...panes.current.current.groups.flatMap(g=>g.win?[bind(g.win,g.id)]:[])];
    return ()=>unbind.forEach(remove=>remove());
  },[windowIds]);

  const activeTab = tabs.find((tab) => tab.id === active)!;
  const currentTaskReminder = taskReminder?.root === workspace?.root ? taskReminder : null;
  const reminderSummary = currentTaskReminder?.summary;

  // A notification can arrive while startup is restoring tabs or while a
  // manual save holds the editor lock. Do not lose it to run()'s busy guard.
  useEffect(()=>{
    if(!pendingReminder)return;
    if(pendingReminder.root!==workspaceRef.current?.root){
      requestReminder(undefined);
      return;
    }
    if(busy || busyRef.current || settings || closePrompt)return;
    requestReminder(undefined);
    openTasks(pendingReminder.filter);
  },[pendingReminder,workspace?.root,busy,settings,closePrompt]);

  useEffect(() => {
    const root = workspace?.root;
    if (!root) return;
    let current = true;
    let receivedUpdate = false;
    const unlisten = hostPlatform.reminders.onTaskReminder((state) => {
      if (current && state.root === root) {
        receivedUpdate = true;
        setTaskReminder(state);
      }
    });
    const unlistenOpen = hostPlatform.reminders.onOpenTaskReminder((sourceRoot, filter) => {
      if (current && sourceRoot === root && workspaceRef.current?.root === root) {
        requestReminder({root,filter});
      }
    });
    const unlistenQuickAdd = hostPlatform.reminders.onQuickAddTask(() => {
      if (current && workspaceRef.current?.root === root) {
        openTasks(null, true);
      }
    });
    hostPlatform.reminders.getTaskReminder(root).then((state) => {
      if (current && !receivedUpdate) setTaskReminder(state);
    }).catch((error) => {
      if (current && workspaceRef.current?.root === root) setMessage(describe(error));
    });
    return () => { current = false; unlisten(); unlistenOpen(); unlistenQuickAdd(); };
  }, [workspace?.root]);

  useEffect(() => {
    if (activeTab.kind !== 'graph' || !workspace) return;
    let relevant = true;
    hostPlatform.knowledge.graph().then((data) => { if (relevant) setGraph(data); }).catch(() => {
      if (relevant) setMessage('无法读取关系图谱。');
    });
    return () => { relevant = false; };
  }, [activeTab.kind, workspace?.root, index?.revision]);

  useEffect(() => {
    const notePath = focusedNote?.path;
    if (!notePath || !workspace || isCanvas(notePath)) {
      setBacklinks([]);
      return;
    }
    let active = true;
    hostPlatform.knowledge.backlinks(notePath).then((links) => {
      if (active) setBacklinks(links);
    }).catch(() => { if (active) setBacklinks([]); });
    return () => { active = false; };
  }, [focusedNote?.path, workspace?.root, index?.revision]);


  function followWiki(target: string) {
    const [name,fragment]=target.split('#');
    if(workspace&&attachmentType(name)){
      void hostPlatform.knowledge.catalog(workspace.root,false).then(c=>{
        if(workspace.root!==workspaceRef.current?.root)return;
        const hits=c.files.filter(x=>x.path===name||x.path.endsWith('/'+name));
        const f=hits.find(x=>x.path===name)??(hits.length===1?hits[0]:null);
        if(f)void open(f.path);else setMessage('请核对附件路径或重名文件');
      }).catch(e=>setMessage(describe(e)));return;
    }
    const matches = name?resolveWiki(name.replace(/\.md$/i,'')):draft?[{path:draft.path,title:draft.path}]:[];
    if(fragment&&matches.length===1){
      const path=matches[0].path;
      const sourceRoot = workspaceRef.current?.root;
      const jump=async(text:string)=>{
        const {outline} = await import('./markdown.ts');
        if (sourceRoot !== workspaceRef.current?.root) return;
        const line=fragment.startsWith('^')?text.split(/\r?\n/).findIndex(l=>l.trimEnd().endsWith(fragment))+1:outline(text).find(h=>h.text===fragment||h.id===fragment)?.line;
        if(line)void open(path,line);else setMessage('未找到目标章节或内容块');
      };
      if(draft?.path===path)void jump(draft.text).catch(e=>setMessage(describe(e)));
      else void hostPlatform.vault.read(path).then(n=>n&&jump(n.text)).catch(e=>setMessage(describe(e)));
      return;
    }
    if (matches.length === 0) setMessage('找不到链接目标：' + target);
    else if (matches.length === 1) void open(matches[0].path);
    else setLinkOptions(matches);
  }

  function followLink(href: string,source=draft?.path,doc=document) {
    if (!source) return;
    try {
      if (href.startsWith('#')) {
        doc.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ block: 'start' });
        return;
      }
      const relative = decodeURIComponent(href.split(/[?#]/)[0]);
      if (/[:\\]/.test(relative) || relative.startsWith('/')) return;
      if (!attachmentType(relative)&&!/\.(md|canvas|pdf)$/i.test(relative)) return;
      const target = source.split('/').slice(0, -1);
      for (const segment of relative.split('/')) {
        if (segment === '..') {
          if (!target.length) return;
          target.pop();
        } else if (segment && segment !== '.') target.push(segment);
      }
      void open(target.join('/'));
    } catch {
      setMessage('无法识别该链接。');
    }
  }

  function jumpReference(from:number,to:number){
    const page=independent, file=page??draft;
    if(!file||!file.path.toLowerCase().endsWith('.md'))return;
    const editor=page?panes.editors.current.get(panes.focusId):view.current;
    if(!editor||editor.state.sliceDoc()!==file.text){setMessage('笔记内容已变化，请重新选择引用。');return}
    if(page)panes.update(page,{mode:'源码'},true);else{panes.focus();setMode('源码')}
    // Markdown 偏移包含 CRLF 中的回车，编辑器每行只计一个换行位置。
    const pos=(n:number)=>file.text.slice(0,n).replace(/\r\n/g,'\n').length;
    const anchor=pos(from),head=pos(to);
    requestAnimationFrame(()=>{
      if(!editor.dom.isConnected||editor.state.sliceDoc()!==file.text)return;
      editor.dispatch({selection:{anchor,head},scrollIntoView:true});
      editor.dom.ownerDocument.defaultView?.focus();editor.focus();
    });
  }
  const canvasActive = draft !== null && isCanvas(draft.path);
  const changed = draft !== null && draft.text !== draft.baseline.text;
  const inConflict = draft?.conflict !== undefined;
  const status = inConflict ? '检测到外部变更' : saveState === 'saving' ? '正在保存…' :
    saveState === 'error' ? '保存失败' : changed ? '未保存' : draft ? '已保存到本地' :
      workspace ? '笔记库已打开' : busy ? '正在读取…' : '未打开笔记库';

  const compared=gitHistory&&panes.owner(gitHistory.file)?.pages.find(p=>p.path===gitHistory.file&&p.path!==draft?.path);
  const wordCount=useMemo(()=>{
    if(!focusedNote?.path.toLowerCase().endsWith('.md'))return null;
    let count=0;
    const words=/\p{Script=Han}|[\p{Script=Latin}\p{Number}_]+|[\p{Letter}]/gu;
    while(words.exec(reportText))count++;
    return count;
  },[reportText,focusedNote?.path]);
  const focusedKey=independent?.key ?? (draft?String(draft.editorKey):undefined);
  const libraryTools = <LibraryTools workspace={!!workspace} busy={busy} selected={leftView}
    openFiles={() => showSide('files')} search={() => setSearchTag('')} tags={() => showSide('tags')}
    shortcuts={() => showSide('shortcuts')} />;

  const taskMode = activeTab.kind === 'tasks';
  const sidebar = taskMode ? taskSidebar : panels.left;
  const compactRail=railCollapsed||(!manual.rail&&width<1200);
  const inspector = !taskMode && panels.right && (manual.right || width>=1000);
  const togglePanel = (side: 'left' | 'right') => {
    if (taskMode) setTaskSidebar((old) => !old);
    else if(side==='right'){
      override(old=>({...old,right:true}));setPanels(old=>({...old,right:!inspector}));
    }else setPanels((old) => ({ ...old, left: !old.left }));
  };

  const {widths} = panes.layout;
  // 只在手动调整后指定宽度。窗口缩小时，保留编辑区域与原生标题栏按钮的空间。
  const sideSize = (value?:number) => value ? 'min('+value+'px,max(184px,28vw))' : undefined;
  useEffect(()=>hostPlatform.shell.onTrayAction(cmd=>{
    if(cmd==='update'){void hostPlatform.updates.updateCommand('show');return}
    if(busyRef.current||document.querySelector('.modal-layer:not([style*="display: none"])'))return;
    if(cmd==='settings'){configure(true);return}
    if(!workspace)return;
    if(cmd==='note'){if(taskMode){showTab(newHome(),false);updateDraft(null)}showCreate('new')}
    if(cmd==='daily')daily();
    if(cmd==='task')openTasks(null,true);
    if(cmd==='today'||cmd==='overdue')openTasks(cmd==='today'?'今天到期':'已逾期');
    if(cmd==='sync'){
      if(sync.state.hasConflict)sync.open('冲突');
      else if(!sync.state.busy&&!sync.state.config.paused)void sync.request({kind:'preview'}).then(r=>{
        if(r.error||r.plan)sync.open(r.hasConflict?'冲突':'同步');
      });
    }
  }));
  useEffect(()=>{
    const s=sync.state,c=s.config,css=getComputedStyle(document.documentElement);
    const active=c.provider!=='local'&&c.provider!=='external';
    const caption=!active?(c.provider==='local'?'仅保存在本机':'由外部程序同步'):
      s.busy?'正在同步…':c.paused?'同步已暂停':s.hasConflict?'存在文件冲突':s.error?'同步失败':
      s.retryAt?'等待重试':s.blocked?'同步待处理':s.last?'上次同步 '+new Date(s.last).toLocaleString():'尚未同步';
    void hostPlatform.shell.trayStatus({root:workspace?.root||'',caption,canSync:active&&!c.paused&&!s.busy,
      conflict:!!s.hasConflict,font:css.getPropertyValue('--note-font'),accent:css.getPropertyValue('--accent'),
      scale:Math.max(.88,Math.min(1.25,(parseFloat(css.getPropertyValue('--note-font-size'))||15)/15))});
  },[workspace?.root,sync.state,theme,settings,index]);
  const sidebarStyle = {
    '--left-choice': sideSize(widths.left),
    '--right-choice': sideSize(widths.right),
  } as React.CSSProperties;
  const resizeSidebar = (side: 'left' | 'right') => <SidebarGrip side={side} widths={widths}
    change={(next,remember)=>panes.set({widths:next},remember)}/>;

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
      <nav className="sidebar" aria-label={taskMode ? '任务分类' : '笔记'} hidden={!sidebar}>
        {sidebar && resizeSidebar('left')}
        {taskMode && <div className="task-sidebar" ref={setTaskSidebarHost} />}
        <div className="note-browser" hidden={taskMode}>
        {leftView === 'shortcuts' ? <QuickAccessPanel
            favorites={shortcuts.favorites} recent={shortcuts.recent} active={draft?.path} busy={busy}
            open={(path) => void open(path)} toggleFavorite={toggleFavorite} /> : <>
          <div className="side-heading"><span>{leftView === 'files' ? '笔记文件' : '标签筛选'}</span>
            {leftView === 'files' && <div className="file-heading-actions">
              <button type="button" className="icon-button" title="新建笔记" aria-label="新建笔记"
                disabled={!workspace || busy} onClick={() => showCreate('new')}><FilePlus2 size={17} /></button>
              <AttachmentToggle key={workspace?.root} root={workspace?.root} />
              <button type="button" className="icon-button" title="新建文件夹" aria-label="新建文件夹"
                disabled={!workspace || busy} onClick={() => showCreate('folder')}><FolderPlus size={17} /></button>
              {workspace && <TreeOptions root={workspace.root} entries={visible} begin={showCreate}/>}
              <button type="button" className="icon-button" title="回收站" aria-label="回收站"
                disabled={!workspace || busy} onClick={showTrash}><Trash2 size={16} /></button>
            </div>}
          </div>
          {leftView === 'files' && (workspace
            ? <FileTree starMany={paths=>{updateShortcuts({...shortcuts,favorites:[...paths,...shortcuts.favorites]});setMessage('已收藏 '+paths.length+' 个文档')}} key={workspace.root} root={workspace.root} entries={visible} begin={showCreate}
              active={'path' in activeTab ? activeTab.path : draft?.path}
              creating={createAs && createAs!=='copy' && createAs!=='daily' ? {parent:createFolder,node:
                <NewEntry kind={createAs} parent={createFolder} name={name} change={v=>{setName(v);setMessage('');}}
                  templates={templates.map(t=>t.path)} template={template} select={setTemplate} error={message} busy={busy}
                  cancel={()=>{setCreateAs(null);setMessage('');}} submit={createNote}/>} : undefined}
              action={fileAction} choose={chooseFileAction} move={moveFile} busy={busy} error={message} open={(path) => {
                openResource(path);
              }} />
            : <p className="side-empty">打开一个文件夹以浏览笔记。</p>)}
          <TagList tags={index?.tags ?? []} choose={setSearchTag} />
          {leftView === 'tags' && !index?.tags.length && <p className="side-empty">暂无标签。</p>}
        </>}
        </div>
        <div className="vault-bar">
          <div className="vault-label">
            <span className="brand-mark" aria-hidden="true"><LibraryBig size={14}/></span>
            <button className="workspace-name" title={workspace?.root} onClick={e=>recentMenu({x:e.clientX,y:e.clientY})}>{workspace?.name ?? '笔记库'}</button>
          </div>
          {workspace&&<button className="icon-button" title="模板管理" aria-label="模板管理" disabled={busy} onClick={()=>libraryTemplates(true)}><Copy size={16}/></button>}
          <button type="button" className="icon-button" disabled={busy} onClick={()=>chooseVault()}
            title={workspace ? '切换笔记库' : '打开笔记库'} aria-label={workspace ? '切换笔记库' : '打开笔记库'}><FolderOpen size={17} /></button>
        </div>
      </nav>

      <PaneLayout panes={panes} tabHost={splitTabs} notes={notes} main={draft?.path} mainText={draft?.text} busy={busy} run={run} open={open}
        closePage={closePane} tabHistory={tabHistory} star={toggleFavorite} favorites={shortcuts.favorites} history={showVersions} followWiki={followWiki} followLink={followLink}
        join={mergePages} index={index} hidden={taskMode} attachments={addAttachments}
        refresh={async()=>{if(workspace)await refreshFiles(workspace.root)}}>
      <main className="work">
        {message && !createAs && !fileAction && !gitHistory && !gitConflict && !closePrompt && <div className="banner error" role="alert">
          <span>{message}</span>
          <button className="icon-button" aria-label="关闭提示" onClick={() => setMessage('')}><X size={16} /></button>
        </div>}
        {!later && saveOptions.prompt && (recovery.items.length>0 || recovery.damaged>0 || recovery.notice) &&
          <aside className="draft-banner" aria-label="草稿恢复提示">
            <span>{recovery.items.length?'发现 '+recovery.items.length+' 条未处理草稿':recovery.notice||'部分草稿无法读取'}</span>
            <button className="button" disabled={busy} onClick={manageDrafts}>查看草稿</button>
            <button className="button" onClick={()=>deferRecovery(true)}>稍后处理</button>
          </aside>}
        {reminderSummary && <aside className="task-reminder-banner" aria-label="到期任务提醒">
          <span className="task-reminder-title"><Bell size={16} aria-hidden="true" /><span role="status">任务到期提醒</span></span>
          {reminderSummary.dueToday > 0 && <button type="button" className="button" disabled={busy}
            onClick={() => openTasks('今天到期')}>今天到期（{reminderSummary.dueToday}）</button>}
          {reminderSummary.overdue > 0 && <button type="button" className="button" disabled={busy}
            onClick={() => openTasks('已逾期')}>已逾期（{reminderSummary.overdue}）</button>}
          <button className="button" disabled={busy} onClick={()=>void run(async()=>{if(workspace)setTaskReminder(await hostPlatform.reminders.snooze(workspace.root,reminderSummary.date))})}>延后 15 分钟</button>
          <button type="button" className="icon-button task-reminder-dismiss" aria-label="关闭到期提醒"
            disabled={busy} onClick={dismissTaskReminder}><X size={16} /></button>
        </aside>}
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
          <NoteHeader fromSelection={fromSelection} share={beginShare} path={draft.path} busy={busy} dirty={changed} blocked={inConflict}
            favorite={shortcuts.favorites.includes(draft.path)} star={()=>toggleFavorite(draft.path)}
            mode={mode} change={setMode} history={()=>showVersions()} save={()=>void run(async()=>{await save(false,false,true)})}/>
          {!inConflict && changed && (draft.manualOnly || saveState==='error') &&
            <aside className="draft-banner" aria-label="待处理修改">
              <span>{saveState==='error'?'保存失败 · '+saveError:
                (draft.recovered?'草稿':'历史版本')+'已载入，确认保存后才会写入原文件。'}</span>
              {saveState==='error'&&<button className="button" disabled={busy} onClick={()=>void run(async()=>{await save(false,false,true)})}>重试保存</button>}
              <button className="button" disabled={busy} onClick={()=>showCreate('copy')}><Copy size={14}/>另存副本</button>
              <button className="button" disabled={busy} onClick={()=>void run(async()=>{
                if(!window.confirm('放弃当前未保存内容和对应的本地草稿，重新读取磁盘版本？'))return;
                const latest=await hostPlatform.vault.read(draft.path);
                if(!latest)throw Error('找不到原文件，编辑内容已保留，请另存副本。');
                auto.forget(String(draft.editorKey));
                acceptNote(draft.path,latest);
              })}>重读磁盘</button>
            </aside>}
          {inConflict && <div className="banner conflict" role="alert">
            <div><strong>{draft.conflict ? '磁盘上的笔记已修改' : '磁盘上的笔记已移动或删除'}</strong>
              <p>编辑中的内容仍在。可以先另存副本，再查看磁盘版本。</p></div>
            <div className="banner-actions">
              {draft.conflict&&workspace&&<ConflictCompare key={draft.editorKey} file={draft.path} text={draft.text} root={workspace.root}/>}
              <button className="button" disabled={busy} onClick={() => showCreate('copy')}><Copy size={15} />另存副本</button>
              {draft.conflict && <button className="button" disabled={busy} onClick={() => {
                if (!changed || window.confirm('放弃编辑器中的未保存内容，读取磁盘版本？')) {
                  auto.forget(String(draft.editorKey));
                  acceptNote(draft.path, draft.conflict!);
                  setMessage('');
                }
              }}>读取磁盘版本</button>}
            </div>
          </div>}
          {!canvasActive && mode !== '阅读' &&
            <EditorToolbar disabled={busy} act={(action) => {
              if (view.current && !busyRef.current) setMessage(format(view.current, action) ?? '');
            }} />}
          {canvasActive ? <Suspense fallback={<p className="base-notice">正在加载白板…</p>}><CanvasView focusId={cardFocus?.path===draft.path?cardFocus.id:undefined} key={draft.editorKey} text={draft.text} notes={notes} disabled={busy}
            change={(text) => { if (draftRef.current?.editorKey===draft.editorKey) updateDraft({ ...draftRef.current, text }); }}
            openFile={(path, subpath) => {
              if (notes.some((note) => note.path === path)) {
                if (subpath?.startsWith('#') && /\.md$/iu.test(path)) {
                  const sourceRoot = workspaceRef.current?.root;
                  void hostPlatform.vault.read(path).then(async (note) => {
                    if (!note) throw new Error('该笔记已移动或删除。');
                    const target = decodeURIComponent(subpath.slice(1));
                    let line: number | undefined;
                    if (target.startsWith('^')) {
                      const blockId = target.slice(1);
                      const blockLine = note.text.split(/\r?\n/u).findIndex((value) =>
                        /(?:^|\s)\^([^\s]+)\s*$/u.exec(value)?.[1] === blockId);
                      if (blockLine >= 0) line = blockLine + 1;
                    } else {
                      const {outline} = await import('./markdown.ts');
                      const heading = outline(note.text).find((item) => item.id.toLocaleLowerCase() === target.toLocaleLowerCase() ||
                        item.text.toLocaleLowerCase() === target.toLocaleLowerCase());
                      line = heading?.line;
                    }
                    if (sourceRoot === workspaceRef.current?.root) return open(path, line, note.revision);
                  }).catch((error) => setMessage(describe(error)));
                } else void open(path);
              } else if (attachmentType(path)) {
                void open(path)
              }
            }}
            openLink={(url) => {
              if (/^https?:\/\//iu.test(url)) void hostPlatform.shell.openLink(url).catch((error) => setMessage(describe(error)));
            }}
            loadImage={(path) => hostPlatform.attachments.image('root.md', path.split('/').map(encodeURIComponent).join('/'))} /></Suspense>
            : <div className={'document ' + (mode === '分栏' ? 'split' : '')}>
            <Editor jump={!busy && workspace && !panes.focusId ? panes.jump.forEditor(workspace.root,'',String(draft.editorKey),draft.path) : undefined}
              tableKey={JSON.stringify([workspace?.root,draft.path])} key={draft.editorKey} initial={draft.text} resume={draft.resume} selection={draft.selection} hidden={mode === '阅读'} live={mode === '即时预览'} choices={notes}
              onAttachments={addAttachments} loadImage={(href) => hostPlatform.attachments.image(draft.path, href)}
              openLink={(kind, target) => {
                if (kind === 'wiki') followWiki(target);
                else if (/^https?:\/\//i.test(target)) void hostPlatform.shell.openLink(target).catch((error) => setMessage(describe(error)));
                else followLink(target);
              }}
              onReady={(instance,owner) => {
                if(!instance){if(view.current===owner)view.current=null;return;}
                if(draftRef.current?.editorKey!==draft.editorKey) return;
                view.current=instance;
                if(busyRef.current)lockEditor(instance,true);
              }} onChange={(text) => {
                const current=draftRef.current;
                if (current?.editorKey===draft.editorKey && current.path===draft.path &&
                    workspaceRef.current?.root===workspace?.root && current.text!==text)
                  updateDraft({ ...current, text });
              }} />
            {(mode === '分栏' || mode === '阅读') && <div className="preview"><Suspense fallback={<p className="side-empty">正在加载预览…</p>}><Preview desktop={desktop} root={workspace?.root} note={draft.path} text={displayText} openNote={followLink} openWiki={followWiki} resolveWiki={resolveWiki} /></Suspense></div>}
          </div>}
        </> : <section className="welcome">
          <div className="welcome-mark"><img src="./dotmorn-one.svg" alt="DotMorn One"/></div>
          <h1>{workspace ? '新标签页' : '打开你的笔记库'}</h1>
          {!workspace && <p className="brand-line">DotMorn One · 连接知识，付诸行动。<small>笔记保存在你选择的本地文件夹。</small></p>}
          <div className="welcome-actions">
            <button type="button" className="button primary" disabled={busy}
              onClick={() => workspace ? showCreate('new') : chooseVault()}>
              {workspace ? <FilePlus2 size={17} /> : <FolderOpen size={17} />}
              {workspace ? (notes.length ? '新建笔记' : '新建第一篇笔记') : '选择文件夹'}
              {workspace ? <kbd>Ctrl+N</kbd> : <ArrowUpRight size={15} />}
            </button>
            {!workspace && !newLibrary && cloneURL===undefined && <>
              <button className="button" disabled={busy} onClick={()=>nameLibrary({name:'我的笔记',sample:false})}><FolderPlus size={16}/>创建笔记库</button>
              <button className="button" disabled={busy} onClick={()=>nameLibrary({name:'DotMorn One 示例',sample:true})}><LibraryBig size={16}/>创建示例笔记库</button>
              <button className="button" disabled={busy} aria-expanded={remoteStart} onClick={()=>selectRemote(!remoteStart)}><FolderOpen size={16}/>从远程打开</button>
              {remoteStart&&<>
                <button className="button" disabled={busy} onClick={()=>chooseVault(undefined,undefined,undefined,true)}>选择本地目录并设置同步</button>
                <small>WebDAV / S3 建议选择空文件夹，连接后先预览。</small>
                <button className="button" disabled={busy} onClick={()=>setCloneURL('')}><GitBranch size={16}/>从 Git 仓库克隆</button>
              </>}
            </>}
            {!workspace && cloneURL!==undefined && <form onSubmit={e=>{
              e.preventDefault();if(!busy&&cloneURL.trim()){chooseVault(undefined,cloneURL.trim());setCloneURL('')}
            }}>
              <input type="password" autoComplete="off" className="field" aria-label="克隆仓库地址"
                placeholder="SSH 或 HTTPS 仓库地址" autoFocus value={cloneURL} onChange={e=>setCloneURL(e.target.value)}/>
              <small>使用本机 Git 认证，地址中请勿填写凭据。</small>
              <button type="submit" className="button" disabled={busy||!cloneURL.trim()}><GitBranch size={16}/>克隆到空目录</button>
              <button type="button" className="button" disabled={busy} onClick={()=>setCloneURL(undefined)}>取消</button>
            </form>}
            {!workspace && newLibrary && <form onSubmit={e=>{e.preventDefault();chooseVault(undefined,undefined,newLibrary)}}>
              <input className="field" aria-label="新笔记库名称" autoFocus maxLength={100} value={newLibrary.name}
                onChange={e=>nameLibrary({...newLibrary,name:e.target.value})}/>
              <button className="button" type="submit" disabled={busy||!newLibrary.name.trim()}><FolderPlus size={16}/>选择位置并创建{newLibrary.sample?'示例库':'笔记库'}</button>
              <button className="button" type="button" disabled={busy} onClick={()=>nameLibrary(undefined)}>取消</button>
            </form>}
            {workspace && <button type="button" className="button" disabled={busy} onClick={() => setSearchTag('')}>
              <Search size={16} />打开笔记<kbd>Ctrl+O</kbd>
            </button>}
            {workspace && <button type="button" className="button" disabled={busy} onClick={() => showCreate('canvas')}>新建白板</button>}
            {workspace && <button type="button" className="button" disabled={busy} onClick={() => showCreate('base')}>
              <TableProperties size={16} />新建数据库
            </button>}
          </div>
        </section>}
      </main>
      </PaneLayout>

      <aside className="outline" aria-label="笔记大纲" hidden={!inspector}>
        {inspector && resizeSidebar('right')}
        <div className="outline-scroll">
        <div className="inspector-tabs segmented">
          <button type="button" aria-pressed={rightView === 'outline'} onClick={() => setRightView('outline')}><ListTree size={15} />大纲</button>
          <button type="button" aria-pressed={rightView === 'backlinks'} onClick={() => setRightView('backlinks')}>反向链接</button>
          <button type="button" aria-pressed={rightView==='out'} onClick={()=>setRightView('out')}>出链</button>
        </div>
        {rightView==='out' && focusedNote?<Suspense fallback={null}><Outgoing jump={jumpReference} entries={visible} path={focusedNote.path} text={focusedNote.text} notes={notes} open={open} choose={setLinkOptions} repair={openBrokenLinks}/></Suspense>:rightView === 'outline' ? <>
        {focusedNote && !isCanvas(focusedNote.path) ? inspector && <Suspense fallback={null}>
          <NoteOutline text={reportText} jump={item => {
            const editor=panes.editors.current.get(panes.focusId);
            if(editor)goToLine(editor,item.line);
            else if(mode==='阅读')document.getElementById(item.id)?.scrollIntoView({block:'start'});
            else if(workspace && draft)panes.jump.request(workspace.root,'',String(draft.editorKey),draft.path,item.line);
          }}/>
        </Suspense> : <p className="side-empty">打开笔记后可查看标题。</p>}
        </> : focusedNote && !isCanvas(focusedNote.path) ? <BacklinkList links={backlinks} open={(link) => { void open(link.path, link.line); }} />
          : <p className="side-empty">打开笔记后可查看反向链接。</p>}
        </div>
      </aside>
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
  </div>;
}
