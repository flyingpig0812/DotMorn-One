import {manager,prepareMcp} from '../mcp/manager.ts';
import {exclusive,directory,write} from '../mcp/common.ts';
import {Updates} from './update-manager.ts';
import {packageKind,prepareHelper,confirmStartup} from './update-install.ts';
import {Notification as UpdateNotification} from 'electron';
declare const DOTTASK_UPDATE_PUBLIC_KEY:string;
let updates:Updates;
let updating=false;
import {checkRelease,verifyArtifact,preserveProfile} from './updates.ts';
import {clearTransfer,share} from './share.ts';
import {sanitize} from './workspace-session.ts';
import {fitBounds,type Bounds} from '../shared/locations.ts';
import {batchReplace} from './replace.ts';
import {catalog,pdfData} from './catalog.ts';
import {randomUUID} from 'node:crypto';
import {SyncManager} from './sync/manager.ts';
import {SyncProblem} from './sync/policy.ts';
import type {SyncRequest} from '../shared/sync.ts';
let syncManager:SyncManager|undefined;
import { app, clipboard, safeStorage, screen, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, powerMonitor, shell } from 'electron';
import { watch, constants, existsSync, writeFileSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { windowsAppId } from './windows-identity.ts';
import { programPath } from './program-path.ts';
import {working,validateMerged,writeVersion} from './conflict-files.ts';
import { History } from './history.ts';
import type { BackupAction } from '../shared/history.ts';
let history:History;
import { Vault } from './vault.ts';
import { createLibrary } from './welcome.ts';
import { DraftStore } from './drafts.ts';
import { readSaveSettings, writeSaveSettings } from './save-settings.ts';
import type { DraftAction, DraftInput, DraftKey, SaveSettings } from '../shared/drafts.ts';
import { FileManagement } from './file-management.ts';
import {protocol,session as electronSession} from 'electron';
import {read as readConfig} from '../mcp/common.ts';
import {defaults,validateNetwork,type NetworkSettings,type RouteTest} from '../shared/network.ts';
import {configureNetwork,networkSettings,usingRoute,updateError} from './network.ts';
import {probeRelease} from './update-download.ts';
const networkFile=()=>path.join(app.getPath('userData'),'network.json');
async function testNetwork(value:NetworkSettings):Promise<RouteTest[]>{
  const prefs=validateNetwork(value);
  const modes:NetworkSettings['mode'][]=prefs.mode==='auto'?['direct','system']:[prefs.mode];
  return Promise.all(modes.map(async mode=>{
    const start=Date.now();
    let step='',proxyUsed=false;
    const result=(ok:boolean,detail:string)=>({
      route:mode==='direct'?'直连':mode==='custom'?'自定义代理':proxyUsed?'系统代理':'系统设置',
      ok,detail,ms:Date.now()-start
    });
    try{
      await usingRoute({...prefs,mode},send=>probeRelease(AbortSignal.timeout(25000),send,
        name=>{step=name},updates.state.kind),fetch,(_,proxy)=>{proxyUsed||=!!proxy});
      return result(true,mode==='system'&&!proxyUsed?'系统返回直连，更新地址可用':'版本、清单、签名及下载地址均可访问');
    }catch(e){return result(false,step+' · '+updateError(e))}
  }));
}
import {group as assetGroup,restricted} from '../shared/attachment-formats.ts';
import {startBatch,chunk,finishBatch,discard} from './attachment-import.ts';
import {serveMedia,attachmentPreview} from './attachment-preview.ts';
import { attachmentFile } from './attachments.ts';
import type { MoveRequest, TrashItem } from '../shared/file-management.ts';
import { KnowledgeIndex } from './knowledge-index.ts';
import { evaluateBase } from './bases.ts';
import { changeBaseView, describeBaseEditor, manageBaseView } from './base-editor.ts';
import type { BaseEditorRequest, BaseEditorResult, BaseManageRequest } from '../shared/bases.ts';
import { fixBrokenLinks, scanBrokenLinks } from './references.ts';
import { TaskReminders } from './task-reminders.ts';
import { configureTaskNotificationShortcut, registerTaskNotificationIdentity, sendTaskDeadlineNotification,
  sendTestTaskNotification, taskNotificationStatus, refreshShortcutIcons } from './windows-task-notifications.ts';
import { GitService } from './git-service.ts';
import { loadSession, saveSession } from './workspace-session.ts';
import { changePropertyViews, loadPropertyViews } from './property-views.ts';
import type { GitAction, GitConflictResolution } from '../shared/workbench.ts';
import { type BatchNotePropertyChange, type BrokenLinkFix, type Note, type NotePropertyChange, type TaskChange, type TaskDeadlineFilter, type TaskDraft, type TaskEdit, type TaskImportEntry, type TaskInboxEdit, type TaskInboxMove, type TaskInboxMutation, type TaskQuickAddSettings, type TaskQuickAddState } from '../shared/contracts.ts';
import { isTheme, themeColors, type Theme } from '../shared/theme.ts';

app.setName('DotMorn One');
// Electron 默认按产品名定位配置。沿用存在的旧目录，不复制、不合并，也不覆盖测试指定的独立配置。
const legacyProfile = ['MyNode', 'DotTask'].map(name => path.join(app.getPath('appData'), name)).find(existsSync);
if (!app.commandLine.hasSwitch('user-data-dir') && legacyProfile) {
  app.setPath('userData', legacyProfile);
  app.setPath('sessionData', legacyProfile);
}
import {DesktopTray} from './tray.ts';
let tray:DesktopTray|undefined;
// Keep the PNG for the tray, which builds its own scale representations.
const trayIcon = path.join(__dirname, 'dotmorn-one.png');
const icoPath = path.join(__dirname, 'dotmorn-one.ico');
const windowIcon = process.platform === 'win32' && existsSync(icoPath) ? icoPath : trayIcon;

function configureTaskbar(win: BrowserWindow) {
  if (process.platform !== 'win32') return;
  if (app.isPackaged) {
    // A portable app's process.execPath points into a temporary extraction directory.
    const executable = programPath();
    win.setAppDetails({
      appId: windowsAppId,
      appIconPath: executable,
      appIconIndex: 0,
      relaunchCommand: '"' + executable + '"',
      relaunchDisplayName: 'DotMorn One',
    });
  }
  let lastDisplay = '';
  function refresh() {
    if (win.isDestroyed() || win.isMinimized()) return;
    const display = screen.getDisplayMatching(win.getBounds());
    const key = display.id + ':' + display.scaleFactor;
    if (key === lastDisplay) return;
    lastDisplay = key;
    win.setIcon(windowIcon);
  }
  refresh();
  // Windows emits move without moved for programmatic monitor changes.
  win.on('move', refresh);
  win.on('restore', refresh);
  win.on('show', refresh);
  const reapply = () => { lastDisplay = ''; refresh(); };
  screen.on('display-metrics-changed', reapply);
  screen.on('display-added', reapply);
  screen.on('display-removed', reapply);
  win.once('closed', () => {
    screen.removeListener('display-metrics-changed', reapply);
    screen.removeListener('display-added', reapply);
    screen.removeListener('display-removed', reapply);
  });
}
registerTaskNotificationIdentity();
let frames:Record<string,Bounds>={};
const framesFile=()=>path.join(app.getPath('userData'),'frames.json');
function placeWindow(main:boolean,index=0){
 const primary=screen.getPrimaryDisplay();
 return fitBounds(frames[main?'main':'pane'+index],[primary,...screen.getAllDisplays().filter(s=>s.id!==primary.id)].map(s=>s.workArea),main);
}
function watchWindow(w:BrowserWindow,key:string){
 const record=()=>{
  if(w.isDestroyed()||w.isMinimized())return;
  frames[key]=w.getNormalBounds();
  try { writeFileSync(framesFile(),JSON.stringify(frames)); }catch{/* 非关键显示设置 */}
 };
 w.on('moved',record);w.on('resized',record);w.on('close',record);
}
let profileStatus='';
let window: BrowserWindow | null = null;
const auxiliary=new Map<string,{root:string; child?:BrowserWindow}>();
function dropPane(id:string) {
  const pane=auxiliary.get(id);
  auxiliary.delete(id);
  if (pane?.child && !pane.child.isDestroyed()) pane.child.destroy();
}
import {applyRules,loadPrefs,storePrefs} from './index-settings.ts';
import {preferences} from '../shared/scan-rules.ts';
import {cachePath,clearCache,orphanCaches} from './index-cache.ts';
import {LibraryJobs} from './background.ts';
let jobs:LibraryJobs|undefined;
let vault: Vault | null = null;
let knowledge: KnowledgeIndex | null = null;
let taskReminders: TaskReminders | null = null;
let files: FileManagement | null = null;
let drafts: DraftStore;
let draftNotice = '';
let canClose = false;
let closeTimer: ReturnType<typeof setTimeout> | undefined;
let changingWorkspace = false;
let mutation = Promise.resolve();
let theme: Theme = 'dark';
let themeWrite = Promise.resolve();
let quickAddSettings: TaskQuickAddSettings = { enabled: false, accelerator: 'CommandOrControl+Alt+Shift+T' };
let quickAddActive = false;
let quickAddError: string | null = null;

function quickAddPath() {
  return path.join(app.getPath('userData'), 'quick-add.json');
}

async function loadQuickAddSettings(): Promise<TaskQuickAddSettings> {
  try {
    const raw = JSON.parse(await fs.readFile(quickAddPath(), 'utf8')) as Partial<TaskQuickAddSettings>;
    if (typeof raw.enabled === 'boolean' && typeof raw.accelerator === 'string' && raw.accelerator.trim()) {
      return { enabled: raw.enabled, accelerator: raw.accelerator.trim().slice(0, 64) };
    }
  } catch {
    // 默认关闭
  }
  return { enabled: false, accelerator: 'CommandOrControl+Alt+Shift+T' };
}

async function saveQuickAddSettings(value: TaskQuickAddSettings) {
  const file = quickAddPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file + '.tmp', JSON.stringify(value), 'utf8');
  await fs.rename(file + '.tmp', file);
}

function applyQuickAddShortcut(): TaskQuickAddState {
  globalShortcut.unregisterAll();
  quickAddActive = false;
  quickAddError = null;
  if (quickAddSettings.enabled) {
    try {
      const ok = globalShortcut.register(quickAddSettings.accelerator, () => {
        if (!window || window.isDestroyed()) return;
        tray?.restore();
        window.webContents.send('task:quick-add');
      });
      if (ok) quickAddActive = true;
      else quickAddError = '快捷键已被其他程序占用，请更换组合键。';
    } catch {
      quickAddError = '快捷键格式无效，请使用如 CommandOrControl+Alt+Shift+T 的格式。';
    }
  }
  return { settings: quickAddSettings, active: quickAddActive, error: quickAddError };
}

function themePath() {
  return path.join(app.getPath('userData'), 'appearance.json');
}

function overlayFor(value: Theme) {
  if (value === 'lavender') return { color: '#211c27', symbolColor: '#f4f4f7', height: 40 };
  const colors = themeColors[value];
  return { color: colors.panel, symbolColor: colors.text, height: 40 };
}

async function loadTheme() {
  try {
    const saved = JSON.parse(await fs.readFile(themePath(), 'utf8'));
    if (isTheme(saved?.theme)) return saved.theme;
  } catch {
    // 首次启动或配置不可读时，从默认深色启动。
  }
  return 'dark' as const;
}

async function saveTheme(value: Theme) {
  const file = themePath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file + '.tmp', JSON.stringify({ theme: value }), 'utf8');
  await fs.rename(file + '.tmp', file);
}

function checkedVault(root: string) {
  const current = getVault();
  if (current.root !== root) throw new Error('已切换笔记库，请重新操作。');
  return current;
}

function getVault() {
  if (!vault) throw new Error('请先打开笔记库。');
  return vault;
}

function mutate<T>(action: () => Promise<T>) {
  const result = mutation.then(()=>{if(updating)throw Error('正在更新');return exclusive(app.getPath('userData'),action)});
  mutation = result.then(() => undefined, () => undefined);
  return result;
}

function getTaskReminders(root: string) {
  if (!taskReminders || taskReminders.root !== root) throw new Error('当前笔记库已切换。');
  return taskReminders;
}

function openTaskReminder(root: string, filter: TaskDeadlineFilter | null) {
  if (!window || window.isDestroyed() || taskReminders?.root !== root) return;
  tray?.restore();
  window.webContents.send('task-reminder:open', root, filter);
}

function requestTaskReminderCheck() {
  if(tray&&!tray.reminders)return;
  void mutate(async () => {
    const reminders = taskReminders;
    const index = knowledge;
    if (!reminders || !index) return;
    const previousDate = reminders.state().summary?.date;
    if (!(await reminders.check(new Date(), (date) => index.taskDeadlineCounts(date)))) return;
    const state = reminders.state();
    if (window && !window.isDestroyed()) window.webContents.send('task-reminder:changed', state);
    const summary = state.summary;
    if (summary && summary.date !== previousDate && state.settings.systemNotification && taskNotificationStatus() === 'ready') {
      const filter = summary.dueToday > 0 ? '今天到期' : '已逾期';
      void sendTaskDeadlineNotification(summary, () => openTaskReminder(state.root, filter)).catch(() => {
        console.warn('Windows 任务通知未能显示。');
      });
    }
  }).catch(() => {
    // 保存失败时保留当天的重试机会，下次检查仍可提醒。
    console.warn('无法保存任务到期提醒记录，将在下次检查重试。');
  });
}

const recentFile=()=>path.join(app.getPath('userData'),'recent-vaults.json');
async function recentVaults():Promise<string[]>{
  try{
    const list=JSON.parse(await fs.readFile(recentFile(),'utf8'));
    return Array.isArray(list)?list.filter(v=>typeof v==='string'&&path.isAbsolute(v)).slice(0,15):[];
  }catch{return []}
}
import {connectStatistics} from './statistics/service.ts';
let queryStatistics:ReturnType<typeof connectStatistics>|undefined;
async function openVault(root: string) {
  const next = await Vault.open(root);
  if(!path.relative(next.root,app.getPath('userData')))throw Error('请勿将应用数据目录作为笔记库。');
  const prefs=await loadPrefs(app.getPath('userData'),next.root);
  applyRules(app.getPath('userData'),next,prefs);
  next.chooseInbox=async paths=>{
    const {response}=await dialog.showMessageBox(window!,{
      type:'question',title:'选择任务收件箱',message:'检测到多个托管收件箱',
      detail:'本次打开笔记库期间，新建和导入任务写到哪里？已有任务仍在各自原文件中编辑。',
      buttons:[...paths,'取消'],cancelId:paths.length,defaultId:paths.length,noLink:true,
    });
    return paths[response]??'';
  };
  const probe=await fs.opendir(next.root);
  await probe.close();
  const session=await loadSession(app.getPath('userData'),next.root);
  const archive=await new History(next,app.getPath('userData')).init();
  const config = path.join(app.getPath('userData'), 'workspace.json');
  await fs.mkdir(path.dirname(config), { recursive: true });
  const reminders = taskReminders?.root === next.root
    ? taskReminders : await TaskReminders.open(app.getPath('userData'), next.root);
  const store=new DraftStore(next, app.getPath('userData'));
  const manager=await new SyncManager({vault:next,history:archive,secure:safeStorage,profile:app.getPath('userData'),
    current:()=>vault===next,mutate,
    drafts:async()=>{
      const list=await store.list();
      if(list.damaged||list.notice)throw new SyncProblem('有异常草稿，请先检查保存与恢复。');
      return list.items.map(d=>d.path);
    },
    refresh:async()=>{if(vault===next&&knowledge)await knowledge.refreshChangedFiles(await next.list())}
  }).init();
  try{
    await fs.writeFile(config + '.tmp', JSON.stringify({ root: next.root }), 'utf8');
    await fs.rename(config + '.tmp', config);
  }catch(e){manager.stop();throw e}
  stopTaskWatch?.();await jobs?.close();clearTransfer();syncManager?.stop();
  queryStatistics=connectStatistics(next,app.getPath('userData'));
  vault=next;history=archive;files=new FileManagement(next,app.getPath('userData'));
  drafts=store;syncManager=manager;
  draftNotice = '';
  const index = new KnowledgeIndex(next,()=>{
    if(knowledge===index && window && !window.isDestroyed()) window.webContents.send('knowledge:changed',next.root);
  });
  // 文件事件仅用于加速刷新，原有扫描继续覆盖漏报、删除和重命名。
  const pending=new Map<string,ReturnType<typeof setTimeout>>();
  const current=jobs=new LibraryJobs(next.root,app.getPath('userData'),index,archive,requestTaskReminderCheck);
  current.prefs=prefs;
  try {
    const watcher=watch(next.root,{recursive:true,persistent:false},(event,name)=>{
      if(!current.prefs.automatic||current.cancelled||knowledge!==index)return;
      if(name&&next.exclude?.(name.replaceAll('\\','/')))return;
      if(name?.split(/[\\/]/).some(part=>part.startsWith('.')))return;
      if(knowledge===index&&(event==="rename"||!name||pending.size>256))current.changed();
      if(!name || !/\.md$/i.test(name) || knowledge!==index || pending.size>256)return;
      const file=name.replaceAll('\\','/');
      if(file.split('/').some(segment=>segment.startsWith('.')))return;
      clearTimeout(pending.get(file));
      pending.set(file,setTimeout(()=>{
        pending.delete(file);
        if(knowledge===index&&!current.cancelled&&current.prefs.automatic){
          void index.refreshFile(file).catch(()=>current.changed());
          if(current.prefs.persistent)current.changed();
        }
      },90));
    });
    watcher.on('error',()=>{watcher.close();current.changed()});
    stopTaskWatch=()=>{watcher.close();pending.forEach(clearTimeout);pending.clear()};
  } catch { stopTaskWatch=undefined; }
  knowledge = index;
  taskReminders = reminders;
  current.start();
  const recent=await recentVaults().catch(()=>[] as string[]);
  await fs.writeFile(recentFile(),JSON.stringify([next.root,...recent.filter(p=>p!==next.root)].slice(0,15))).catch(()=>{});

  return { root: next.root, name: path.basename(next.root) || next.root, entries:[], session,jobId:current.id };
}

let stopTaskWatch: (()=>void)|undefined;
function registerHandlers() {
  async function changeBase(request: BaseEditorRequest, save: boolean): Promise<BaseEditorResult> {
    const target = getVault();
    if (!request || request.root !== target.root) throw new Error('当前笔记库已切换。');
    const current = await target.readBaseSnapshot(request.path);
    if (getVault() !== target) throw new Error('当前笔记库已切换。');
    if (!current || current.revision !== request.revision) return { ok: false };
    const { updated, selected } = changeBaseView(current.text, request.view, request.change);
    const result = evaluateBase(updated, knowledge!.noteProperties(), selected);
    if (save && !(await target.saveBase(request.path, updated, current.revision)).ok) return { ok: false };
    return { ok: true, result };
  }
  const fileChanges=new Set([
    'vault:save','vault:create','vault:create-canvas','base:create','base:save-edit','base:manage-view',
    'knowledge:set-property','knowledge:batch-set-property','knowledge:edit-task','knowledge:set-task','work:batchTasks',
    'knowledge:create-inbox-task','knowledge:edit-inbox-task','knowledge:delete-inbox-task','knowledge:move-inbox-task',
    'knowledge:clear-inbox-completed','knowledge:import-inbox-tasks','files:move','files:trash','files:restore-trash',
    'files:finishAssets','files:fix-broken-links',
  ]);
  function handle(channel: string, handler: (...args: any[]) => unknown) {
    ipcMain.handle(channel, (event, ...args) => {
      if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
        throw new Error('无效的应用请求。');
      }
      const result=handler(...args);
      if(fileChanges.has(channel)){
        const root=vault?.root;
        return Promise.resolve(result).then(value=>{
          if(root&&root===vault?.root&&syncManager?.config.onSave&&value!==false&&(value as {ok?:boolean}|null)?.ok!==false)window?.webContents.send('sync:saved',root);
          return value;
        });
      }
      return result;
    });
  }

  handle('mcp:manage',request=>manager(request,vault?.root??''));
  handle('mcp:editing',(root:string,paths:string[])=>mutate(async()=>{
    if(root===vault?.root)await write(path.join(directory(app.getPath('userData')),'editing.json'),{pid:process.pid,root,paths});
  }));
  handle('sync:run',(root:string,request:SyncRequest)=>{
    const current=checkedVault(root);
    if(!syncManager||syncManager.runtime.vault!==current)throw Error('同步设置尚未就绪。');
    return syncManager.request(request);
  });
  handle('work:fileTool', (root: string, file: string, tool: string) => mutate(async () => {
    const target = checkedVault(root);
    const source = await target.resolve(file);
    if (tool === 'reveal') shell.showItemInFolder(source);
    else if (tool === 'relative' || tool === 'absolute') await clipboard.writeText(tool === 'absolute' ? source : file);
    else if (tool === 'link' && /\.md$/iu.test(file)) {
      await clipboard.writeText('[[' + (file.includes('/') ? '' : './') + file.slice(0, -3) + ']]');
    } else if (tool === 'duplicate') {
      await target.guardInbox(file);
      if (!(await fs.stat(source)).isFile()) throw new Error('请选择文件。');
      const ext = path.posix.extname(file);
      for (let i = 1; i <= 500; i++) {
        const name = file.slice(0, -ext.length) + '（副本' + (i > 1 ? ' ' + i : '') + '）' + ext;
        try {
          await fs.copyFile(source, await target.resolve(name, true), constants.COPYFILE_EXCL);
          return name;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        }
      }
      throw new Error('请先调整同名副本。');
    } else throw new Error('无法执行此文件操作。');
    return '';
  }));
  handle('work:fileDates', async (root: string) => {
    const target = checkedVault(root);
    const dates: Record<string, [number, number]> = Object.create(null);
    const pending = [...await target.list()];
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (pending.length) {
        const row = pending.pop()!;
        if (row.children) pending.push(...row.children);
        const info = await fs.stat(await target.resolve(row.path)).catch(() => null);
        if (info) dates[row.path] = [info.birthtimeMs, info.mtimeMs];
      }
    }));
    return dates;
  });
  handle('work:reservePane', (root:string)=>{checkedVault(root); const id=randomUUID();auxiliary.set(id,{root});return id});
  handle('work:dropPane', dropPane);
  handle('library:jobs',(id,version,action)=>{
    if(!jobs||id&&id!==jobs.id)return null;
    if(action&&jobs.id===id)jobs.control(action);
    return jobs.snapshot(version);
  });
  handle('library:prioritize',folder=>jobs?.prioritize(folder));
  handle('library:cancel',()=>jobs?.search.cancel());
  handle('work:query', (q:string,t:string,f:string,d:string,n:number,sort?:string)=>jobs!.search.query([q,t,f,d,n,sort]));
  const activeJob=(id:string)=>{
    if(!jobs||jobs.id!==id||jobs.root!==getVault().root)throw Error('当前笔记库已切换。');
    return jobs;
  };
  handle('work:closeLibrary',(id:string,remove:boolean)=>mutate(async()=>{
    const current=activeJob(id);
    if(syncManager?.busy)throw Error('同步正在执行，请在完成后关闭。');
    const config=path.join(app.getPath('userData'),'workspace.json');
    await write(config,{});
    try{
      if(remove)await write(recentFile(),(await recentVaults()).filter(v=>v!==current.root));
    }catch(e){await write(config,{root:current.root});throw e}
    stopTaskWatch?.();stopTaskWatch=undefined;
    queryStatistics=undefined;
    jobs=undefined;taskReminders=null;knowledge=null;files=null;vault=null;
    syncManager?.stop();syncManager=undefined;clearTransfer();
    for(const key of auxiliary.keys())dropPane(key);
    await current.close();
    // These handles must be accessed through checkedVault while a library is open.
    history=undefined!;drafts=undefined!;draftNotice='';
  }));
  handle('work:unavailable',async()=>{
    const result:string[]=[];
    for(const p of await recentVaults())if(!await fs.stat(p).then(s=>s.isDirectory()).catch(()=>false))result.push(p);
    return result;
  });
  handle('work:libraryFolder',async(id:string,index:boolean)=>{
    const j=activeJob(id);
    const folder=index?path.dirname(cachePath(app.getPath('userData'),j.root)):j.root;
    if(await fs.realpath(folder)!==folder)throw Error('目录不可用');
    if(await shell.openPath(folder))throw Error('无法打开目录');
  });
  handle('work:indexPrefs',(id:string,input?:unknown)=>mutate(async()=>{
    const job=activeJob(id),profile=app.getPath('userData');
    if(!input)return job.prefs;
    const prefs=preferences(input);
    if(JSON.stringify(prefs)!==JSON.stringify(job.prefs)){
      await storePrefs(profile,job.root,prefs);
      await job.reset(prefs);
      applyRules(profile,getVault(),prefs);
      job.start();
    }
    return prefs;
  }));
  handle('work:orphanCaches',async()=>orphanCaches(app.getPath('userData'),[...await recentVaults(),...(vault?[vault.root]:[])]));
  handle('work:clearIndex',(id:string)=>mutate(async()=>{
    const job=activeJob(id);
    await job.reset(job.prefs);
    try{clearCache(app.getPath('userData'),job.root)}
    finally{job.start(false,false,true)}
  }));
  handle('work:recentVaults', (remove?:string)=>mutate(async()=>{
    if(remove&&vault?.root===remove)throw Error('请关闭当前笔记库后再移除。');
    const list=(await recentVaults()).filter(v=>v!==remove);
    if(remove)await fs.writeFile(recentFile(),JSON.stringify(list));
    return list;
  }));
  handle('work:openRecent', (target:string)=>mutate(async()=>{
    if(!(await recentVaults()).includes(target)||!(await fs.stat(target)).isDirectory())throw Error('该笔记库已不可用。');
    return openVault(target);
  }));
  handle('work:batchTasks', (root:string,items:import('../shared/contracts.ts').TaskAnchor[],op:import('../shared/contracts.ts').BatchTaskOp,token?:string)=>mutate(async()=>{
    const result=await checkedVault(root).batchTasks(items,op,token);
    if(token){await refreshAfterFileChange();requestTaskReminderCheck()}
    return result;
  }));
  handle('work:backups', (root:string,input:BackupAction)=>mutate(async()=>{
    checkedVault(root);
    if(input.kind==='choose'){
      const picked=await dialog.showOpenDialog(window!,{title:'选择笔记库外的备份位置',properties:['openDirectory','createDirectory']});
      if(!picked.canceled)await history.choose(picked.filePaths[0]);
    }
    const result=await history.action(input);
    if(result.restored)await refreshAfterFileChange();
    return result;
  }));
  handle('work:cloneVault', (remote:string)=>mutate(async()=>{
    const pick=await dialog.showOpenDialog(window!,{title:'选择独立空目录克隆笔记库',properties:['openDirectory','createDirectory']});
    if(pick.canceled)return null;
    const folder=await fs.realpath(pick.filePaths[0]);
    if(vault && (folder===vault.root||folder.startsWith(vault.root+path.sep)))throw Error('请选择当前库之外的独立空目录。');
    await new GitService(folder).clone(remote);
    return openVault(folder);
  }));
  handle('work:copyCode', async(text:string)=>{if(typeof text!=='string'||text.length>4*1024*1024)throw Error('代码片段过大。');await clipboard.writeText(text)});
  if (process.platform === 'win32') {
    handle('window:minimize', () => window?.minimize());
    handle('window:toggle-maximize', () => {
      if (window?.isMaximized()) window.unmaximize();
      else window?.maximize();
    });
    handle('window:is-maximized', () => window?.isMaximized() ?? false);
    // 与 Alt+F4 共用 close 处理，保留未保存提示、同步检查及布局保存。
    handle('window:close', () => window?.close());
  }
  handle('tray:get',()=>tray?.options);
  handle('tray:set',value=>tray?.configure(value));
  handle('tray:status',value=>tray?.update(value));
  handle('tray:auto',()=>!tray||tray.options.sync||window?.isVisible());
  handle('appearance:get', () => theme);
  handle('appearance:set', (value: unknown) => {
    if (!isTheme(value)) throw new Error('无效的主题选项。');
    theme = value;
    window?.setBackgroundColor(themeColors[value].paper);
    if (process.platform !== 'win32') window?.setTitleBarOverlay(overlayFor(value));
    // 快速连续切换仍按顺序保存，最后一次选择会保留到下次启动。
    const saved = themeWrite.then(() => saveTheme(value));
    themeWrite = saved.catch(() => {});
    return saved;
  });

  handle('vault:restore', () => mutate(async () => {
    try {
      const config = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'workspace.json'), 'utf8'));
      if (typeof config.root === 'string') return await openVault(config.root);
    } catch {
      return null;
    }
    return null;
  }));
  handle('vault:choose', async (create?:{name:string;sample:boolean}) => {
    if (!window || changingWorkspace) return null;
    changingWorkspace = true;
    try {
      const result = await dialog.showOpenDialog(window, {
        title: create?'选择新笔记库的上级目录':'打开或创建笔记库',
        properties: ['openDirectory', 'createDirectory'],
      });
      return result.canceled ? null : await mutate(async () => openVault(create ?
        await createLibrary(result.filePaths[0],create.name,create.sample===true) : result.filePaths[0]));
    } finally {
      changingWorkspace = false;
    }
  });
  handle('vault:save-session', (root: string, session: unknown) => mutate(() => {
    if (getVault().root !== root) throw new Error('当前笔记库已切换。');
    return saveSession(app.getPath('userData'), root, session);
  }));
  handle('vault:list', async () => {
    const target = getVault();
    const index = knowledge!;
    const entries = await target.list();
    if(target===vault&&index===knowledge&&jobs&&!jobs.active&&!jobs.cancelled&&jobs.prefs.automatic)void index.refresh(entries);
    return entries;
  });
  handle('vault:read', (relative: string) => getVault().read(relative));
  handle('vault:create', (name: string, text?: string, template?: string, folder?: string) => mutate(async () => {
    const target = getVault();
    const created = template ? await target.createFromTemplate(name, template, folder) : await target.create(name, text, folder);
    knowledge!.record(created.path, created.note);
    return created;
  }));
  handle('drafts:info',async(root:string,file:string)=>{
    const target=checkedVault(root);
    if(!/\.(md|canvas)$/i.test(file))throw Error('文件类型不支持保存详情。');
    const modified=await target.resolve(file).then(file=>fs.stat(file)).then(stat=>stat.mtimeMs).catch(()=>0);
    // 只运行本地状态查询，不拉取、不提交、也不写同步配置。
    const git=syncManager?.config.provider!=='git'?'':await new GitService(root).state().then(s=>
      !s.installed?'未安装':!s.repository?'当前库未启用':s.conflicts.length?s.conflicts.length+' 项冲突':
        s.changes.length+' 项本地变更 · '+(s.upstream?'领先 '+s.ahead+'，落后 '+s.behind:'未跟踪远端分支')
    ).catch(()=>'本地状态不可用');
    if(checkedVault(root)!==target)throw Error('笔记库已切换。');
    return {modified,backup:history.prefs.last,backupError:history.prefs.failure,git};
  });
  handle('drafts:settings', () => readSaveSettings(app.getPath('userData')));
  handle('drafts:configure', (settings: SaveSettings) => mutate(() => writeSaveSettings(app.getPath('userData'),settings)));
  function activeDrafts(root: string) {
    checkedVault(root);
    return drafts;
  }
  handle('drafts:write', (root: string, value: DraftInput) => mutate(() => activeDrafts(root).put(value)));
  handle('drafts:clear', (root: string, key: DraftKey) => mutate(() => activeDrafts(root).clear(key)));
  handle('drafts:list', (root: string) => mutate(async () => {
    const result = await activeDrafts(root).list();
    return { ...result, notice:draftNotice };
  }));
  handle('drafts:preview', (root: string, key: DraftKey) => mutate(() => activeDrafts(root).preview(key)));
  handle('drafts:resolve', (root: string, key: DraftKey, action: DraftAction) => mutate(async () => {
    const target = await activeDrafts(root).resolve(key,action);
    if (action!=='discard') await refreshAfterFileChange().catch(()=>{});
    return target;
  }));
  // 笔记的文件操作已完成时，草稿迁移错误单独报告，不能重试整个移动或回收。
  async function moveDrafts(...args: Parameters<DraftStore['relocate']>) {
    try { await drafts.relocate(...args); }
    catch { draftNotice='部分草稿的关联路径未能更新，请在恢复前核对原文。'; }
  }
  handle('vault:save', (relative: string, text: string, expected: string, root: string, automatic?: boolean) => mutate(async () => {
    const target = checkedVault(root);
    await target.guardInbox(relative);
    const result = await target.save(relative, text, expected, automatic===true);
    if (result.ok) knowledge!.record(relative, result.note);
    return result;
  }));
  handle('vault:today', (template?: string) => mutate(async () => {
    const created = await getVault().today(template);
    knowledge!.record(created.path, created.note);
    return created;
  }));
  handle('vault:create-canvas', (name: string, content?: string, folder?: string) => mutate(() => getVault().createCanvas(name, content, folder)));
  handle('base:create', (root: string, name: string, folder?: string) => mutate(() => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    return target.createBase(name, folder);
  }));
  handle('base:view', async (root: string, relative: string, view: number | string) => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    const source = await target.readBase(relative);
    if (getVault() !== target) throw new Error('当前笔记库已切换。');
    return evaluateBase(source, knowledge!.noteProperties(), view);
  });
  handle('base:edit-state', async (root: string, relative: string, view: number | null) => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    const current = await target.readBaseSnapshot(relative);
    if (getVault() !== target) throw new Error('当前笔记库已切换。');
    if (!current) throw new Error('数据库已移动或删除。');
    return describeBaseEditor(current.text, current.revision, view, knowledge!.noteProperties());
  });
  handle('base:preview-edit', (request: BaseEditorRequest) => changeBase(request, false));
  handle('base:save-edit', (request: BaseEditorRequest) => mutate(() => changeBase(request, true)));
  handle('base:manage-view', (request: BaseManageRequest) => mutate(async (): Promise<BaseEditorResult> => {
    if (!request || typeof request !== 'object' || typeof request.root !== 'string' || typeof request.path !== 'string' ||
        typeof request.revision !== 'string') throw new Error('无效的视图管理请求。');
    const target = getVault();
    if (target.root !== request.root) throw new Error('当前笔记库已切换。');
    const current = await target.readBaseSnapshot(request.path);
    if (!current || current.revision !== request.revision) return { ok: false };
    const { updated, selected } = manageBaseView(current.text, request.action);
    const saved = await target.saveBase(request.path, updated, request.revision);
    if (!saved.ok) return { ok: false };
    return { ok: true, result: evaluateBase(saved.note.text, knowledge!.noteProperties(), selected) };
  }));
  handle('knowledge:graph', () => {
    getVault();
    return knowledge!.graph();
  });
  handle('git:state', () => new GitService(getVault().root).state());
  handle('git:diff', (file: string) => new GitService(getVault().root).diff(file));
  handle('git:conflict', async (root: string, file: string) => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    const conflict = await new GitService(root).conflict(file);
    const current = Object.fromEntries(await Promise.all(conflict.paths.map(async (item) => [item, await working(target,item)] as const)));
    if (vault !== target) throw new Error('当前笔记库已切换。');
    return { ...conflict, current };
  });
  handle('git:resolve-conflict', (root: string, resolution: GitConflictResolution) => mutate(async () => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    const service = new GitService(root);
    if (!resolution || typeof resolution !== 'object' || typeof resolution.path !== 'string' ||
        typeof resolution.fingerprint !== 'string' || !resolution.revisions || typeof resolution.revisions !== 'object') {
      throw new Error('无效的 Git 冲突解决请求。');
    }
    const conflict = await service.conflict(resolution.path);
    if (conflict.fingerprint !== resolution.fingerprint) throw new Error('Git 冲突版本已发生变化，请重新打开对比。');
    const expectedPaths = Object.keys(resolution.revisions).sort();
    if (expectedPaths.join('\0') !== [...conflict.paths].sort().join('\0') || conflict.paths.some((item) => {
      const revision = resolution.revisions[item];
      return revision !== null && (typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision));
    })) throw new Error('冲突路径版本已失效，请重新打开对比。');
    const text = resolution.text;
    const targetPath = resolution.targetPath;
    const allowedTargets = new Set([conflict.oursPath, conflict.theirsPath].filter((item): item is string => Boolean(item)));
    if (!allowedTargets.size && conflict.basePath) allowedTargets.add(conflict.basePath);
    if (text === null) {
      if(targetPath!==null||!resolution.confirmDelete)throw Error('请明确确认删除此冲突组。');
    } else if (typeof text !== 'string' || typeof targetPath !== 'string' || !allowedTargets.has(targetPath)) {
      throw new Error('请选择冲突组内的 Markdown 保存路径。');
    }
    const current = Object.fromEntries(await Promise.all(conflict.paths.map(async (item) => [item, await working(target,item)] as const)));
    for (const item of conflict.paths) {
      if ((current[item]?.revision ?? null) !== resolution.revisions[item]) throw new Error('笔记在合并期间被修改，请重新打开对比。');
    }
    if(conflict.binary&&text!==null&&text!==conflict.ours&&text!==conflict.theirs)throw Error('请选择一个附件原始版本。');
    if(text!==null)validateMerged(targetPath!,text);
    const changedPaths=conflict.paths.filter(p=>current[p]);
    if(changedPaths.length)await history.capture('Git 冲突处理前',changedPaths);
    if((await service.conflict(resolution.path)).fingerprint!==conflict.fingerprint)throw Error('Git 当前版本已变化。');
    for(const file of conflict.paths)if(((await working(target,file))?.revision??null)!==resolution.revisions[file])throw Error('工作文件已变化。');
    if(resolution.bothPath){
      const other=resolution.bothPath;
      if(text!==conflict.ours||!targetPath||!conflict.oursPath||!conflict.theirsPath||conflict.theirs===null||
        conflict.paths.some(p=>p.toLowerCase()===other.toLowerCase())||path.extname(other).toLowerCase()!==path.extname(targetPath).toLowerCase())
        throw Error('请选择组外的同类型新路径保存传入版。');
      await writeVersion(target,other,conflict.theirs,null);
    }
    let note: Note | null = null;
    if (text === null) {
      await service.resolveConflict(resolution.path, resolution.fingerprint, null, resolution.revisions,
        async (item) => (await working(target,item))?.revision ?? null);
      for (const item of conflict.paths) knowledge!.remove(item);
    } else {
      const file = targetPath!;
      note=await writeVersion(target,file,text,current[file]);
      const revisions = { ...resolution.revisions, [file]: note.revision };
      await service.resolveConflict(resolution.path, resolution.fingerprint, file, revisions,
        async (item) => (await working(target,item))?.revision ?? null);
      for (const item of conflict.paths) knowledge!.remove(item);
      knowledge!.record(file, note);
    }
    if (vault !== target) throw new Error('当前笔记库已切换。');
    const notes = Object.fromEntries(await Promise.all(conflict.paths.map(async (item) => [item, await working(target,item)] as const)));
    return { state: await service.state(), note, notes };
  }));
  handle('git:history', (root: string, file: string) => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    return new GitService(root).history(file);
  });
  handle('git:history-version', async (root: string, file: string, commit: string) => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    const version = await new GitService(root).historyVersion(file, commit);
    const current = await target.read(file);
    if (!current) throw new Error('当前笔记已移动或删除。');
    if (vault !== target) throw new Error('当前笔记库已切换。');
    return { ...version, current };
  });
  handle('git:act', (action:GitAction,value?:string)=>mutate(async()=>{
    if(syncManager?.busy)throw Error('同步正在进行，请稍后再操作。');
    const service=new GitService(getVault().root);
    if(action==='pull'||action==='sync'){
      const state=await service.state();
      if(state.repository && state.upstream && !state.changes.length)await history.capture('Git 拉取前');
    }
    if(action==='stage'&&value){
      const item=await working(getVault(),value).catch(()=>null);
      if(item)await history.capture('Git 暂存前',[value]);
    }
    try{return await service.act(action,value)}
    finally{if(action==='pull'||action==='sync')await refreshAfterFileChange()}
  }));
  handle('knowledge:state', () => {
    getVault();
    return knowledge!.state();
  });
  handle('knowledge:statistics',async(root:string,request:import('../shared/statistics.ts').Request)=>{
    const target=checkedVault(root);
    const result=await queryStatistics!(request,knowledge!.tasks());
    if(target!==vault)throw Error('笔记库已切换');
    return result;
  });
  handle('knowledge:tasks', (root: string) => {
    if (getVault().root !== root) throw new Error('当前笔记库已切换。');
    return knowledge!.tasks();
  });
  handle('task-reminder:get', (root: string) => mutate(async () => getTaskReminders(root).state()));
  handle('task-reminder:set', (root: string, settings: unknown) => mutate(async () => {
    const reminders = getTaskReminders(root);
    await reminders.setSettings(settings);
    requestTaskReminderCheck();
    return reminders.state();
  }));
  handle('task-reminder:dismiss', (root: string, date: string) => mutate(async () => {
    const reminders = getTaskReminders(root);
    reminders.dismiss(date);
    return reminders.state();
  }));
  handle('task-notification:status', (root: string) => {
    getTaskReminders(root);
    return taskNotificationStatus();
  });
  handle('task-notification:configure', (root: string) => mutate(async () => {
    getTaskReminders(root);
    return configureTaskNotificationShortcut();
  }));
  handle('task-notification:test', (root: string) => {
    getTaskReminders(root);
    return sendTestTaskNotification(() => openTaskReminder(root, null));
  });
  handle('knowledge:properties', (root: string) => {
    if (getVault().root !== root) throw new Error('当前笔记库已切换。');
    return knowledge!.noteProperties();
  });
  handle('properties:views', (root: string) => mutate(async () => {
    if (getVault().root !== root) throw new Error('当前笔记库已切换。');
    return loadPropertyViews(app.getPath('userData'), root);
  }));
  handle('properties:change-view', (root: string, action: unknown) => mutate(async () => {
    if (getVault().root !== root) throw new Error('当前笔记库已切换。');
    return changePropertyViews(app.getPath('userData'), root, action);
  }));
  handle('knowledge:read-property', (root: string, relative: string, field: string) => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    return target.readNoteProperty(relative, field);
  });
  handle('knowledge:set-property', (change: NotePropertyChange) => mutate(async () => {
    const result = await getVault().setNoteProperty(change);
    const latest = result.ok ? result.note : result.current;
    if (latest) knowledge!.record(change.path, latest);
    else knowledge!.remove(change.path);
    return result.ok;
  }));
  handle('knowledge:batch-set-property', (change: BatchNotePropertyChange) => mutate(async () => {
    const outcome = await getVault().batchSetNoteProperty(change);
    for (const item of outcome.updated) knowledge!.record(item.path, item.note);
    return {
      updated: outcome.updated.map((item) => item.path),
      conflicts: outcome.conflicts,
      failed: outcome.failed,
    };
  }));
  handle('knowledge:set-task', (change: TaskChange) => mutate(async () => {
    const result = await getVault().setTask(change);
    const latest = result.ok ? result.note : result.current;
    if (latest) knowledge!.record(change.path, latest);
    else knowledge!.remove(change.path);
    return result.ok;
  }));
  handle('knowledge:create-inbox-task', (root: string, task: TaskDraft) => mutate(async () => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    const file=task.parentTask?.path??await target.inboxForAppend();
    const result = await target.createInboxTask(root, task, file);
    const latest = result.ok ? result.note : result.current;
    if (latest) knowledge!.record(file, latest);
    return result.ok;
  }));
  handle('knowledge:edit-inbox-task', (change: TaskInboxEdit) => mutate(async () => {
    const result = await getVault().editInboxTask(change);
    const latest = result.ok ? result.note : result.current;
    if (latest) knowledge!.record(change.path, latest);
    return result.ok;
  }));
  handle('knowledge:edit-task', (change: TaskEdit) => mutate(async () => {
    const result = await getVault().editTask(change);
    const latest = result.ok ? result.note : result.current;
    if (latest) knowledge!.record(change.path, latest);
    else knowledge!.remove(change.path);
    return result.ok;
  }));
  handle('knowledge:delete-inbox-task', (change: TaskInboxMutation) => mutate(async () => {
    const result = await getVault().deleteInboxTask(change);
    const latest = result.ok ? result.note : result.current;
    if (latest) knowledge!.record(change.path, latest);
    return result.ok;
  }));
  handle('knowledge:move-inbox-task', (change: TaskInboxMove) => mutate(async () => {
    const result = await getVault().moveInboxTask(change);
    const latest = result.ok ? result.note : result.current;
    if (latest) knowledge!.record(change.path, latest);
    return result.ok;
  }));
  handle('knowledge:clear-inbox-completed', (root: string, revision: string, file:string) => mutate(async () => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    const result = await target.clearInboxCompleted(root, revision,file);
    if (result.current) knowledge!.record(file, result.current);
    return { ok: result.ok, removed: result.removed };
  }));
  handle('knowledge:import-inbox-tasks', (root: string, entries: TaskImportEntry[]) => mutate(async () => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    const file=await target.inboxForAppend();
    const result = await target.importInboxTasks(root, entries,file);
    if (result.note) knowledge!.record(file, result.note);
    return { ok: result.ok, added: result.added, skipped: result.skipped };
  }));
  handle('task-quick-add:get', (): TaskQuickAddState => ({
    settings: quickAddSettings,
    active: quickAddActive,
    error: quickAddError,
  }));
  handle('task-quick-add:set', (value: unknown) => mutate(async () => {
    if (!value || typeof value !== 'object') throw new Error('快捷键设置无效。');
    const { enabled, accelerator } = value as Partial<TaskQuickAddSettings>;
    if (typeof enabled !== 'boolean' || typeof accelerator !== 'string' || !accelerator.trim() || accelerator.trim().length > 64) {
      throw new Error('请输入有效的快捷键组合。');
    }
    quickAddSettings = { enabled, accelerator: accelerator.trim() };
    await saveQuickAddSettings(quickAddSettings);
    return applyQuickAddShortcut();
  }));
  handle('files:scan-broken-links', (root: string) => mutate(async () => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    return scanBrokenLinks(target);
  }));
  handle('files:fix-broken-links', (root: string, fingerprint: string, fixes: BrokenLinkFix[]) => mutate(async () => {
    const target = getVault();
    if (target.root !== root) throw new Error('当前笔记库已切换。');
    const outcome = await fixBrokenLinks(target, fingerprint, fixes);
    for (const saved of outcome.savedNotes) {
      if (/\.md$/iu.test(saved.path)) knowledge!.record(saved.path, saved.note);
    }
    return {
      ok: outcome.ok,
      fixed: outcome.fixed,
      skipped: outcome.skipped,
      affected: outcome.affected,
      conflicts: outcome.conflicts,
    };
  }));
  handle('knowledge:search', (query: string, tag: string) => {
    getVault();
    if (typeof query !== 'string' || typeof tag !== 'string' || query.length > 256 || tag.length > 512) {
      throw new Error('搜索条件无效。');
    }
    return jobs!.search.query([query,tag,'全部','',80],false).then(r=>r.items);
  });
  handle('knowledge:backlinks', (relative: string) => {
    getVault();
    return knowledge!.backlinks(relative);
  });
  function currentFiles(root: string) {
    if (getVault().root !== root || !files) throw new Error('当前笔记库已切换。');
    return files;
  }

  async function refreshAfterFileChange() {
    const entries = await getVault().list();
    const index = knowledge!;
    await index.refreshChangedFiles(entries);
  }

  handle('files:catalog',(root:string,deep:boolean)=>{currentFiles(root);return catalog(getVault(),deep===true)});
  handle('files:pdf',(root:string,path:string)=>{currentFiles(root);return pdfData(getVault(),path)});
  handle('work:replace',(root:string,request:import('../shared/library.ts').ReplaceRequest,open:string[])=>mutate(async()=>{
    const target=checkedVault(root),list=await drafts.list();
    if(list.damaged||list.notice)throw Error('请先核对异常草稿');
    const result=await batchReplace(target,history,app.getPath('userData'),request,[...open,...list.items.map(d=>d.path)]);
    if(['apply','undo'].includes(request.kind))await refreshAfterFileChange();
    return result;
  }));
  handle('layout:load',async(root:string,session:unknown)=>{
    const target=checkedVault(root),entries=await target.list();checkedVault(root);
    const paths=new Set<string>();function walk(nodes:typeof entries){for(const n of nodes)if(n.children)walk(n.children);else if(!n.managed)paths.add(n.path)}
    walk(entries);return {root,name:path.basename(root),entries,session:sanitize(session,paths)};
  });
  handle('layout:reset',()=>{frames={};for(const w of BrowserWindow.getAllWindows()){if(w.isAlwaysOnTop())continue;w.unmaximize();w.setBounds(placeWindow(w===window))}});
  handle('work:transfer',(root:string,r:import('../shared/transfer.ts').TransferRequest)=>mutate(async()=>{
    const result=await share(window!,checkedVault(root),r);
    if(r.token&&r.format==='import'&&result.ok?.length)await refreshAfterFileChange();
    return result;
  }));
  handle('task-reminder:snooze',(root:string,date:string)=>mutate(async()=>{
    const reminders=getTaskReminders(root);await reminders.snooze(date);return reminders.state();
  }));
  handle('about:details',()=>mutate(async()=>{
    const d=vault?await drafts.list():null;
    return {version:app.getVersion(),platform:process.platform,arch:process.arch,electron:process.versions.electron,
       chrome:process.versions.chrome,node:process.versions.node,profile:app.getPath('userData'),program:programPath(),
       upgrade:profileStatus,pending:!!(d&&(d.damaged||d.notice||d.items.length))};
  }));
  handle('updates:command',async(cmd,prefs)=>{
    if(cmd==='status')void confirmStartup(app.getPath('userData'),app.getVersion()).catch(()=>{});
    if(cmd!=='install')return updates.command(cmd,prefs);
    if(!window?.isVisible()||window.isMinimized()||!window.isFocused())throw Error('请在主窗口确认安装');
    await mutate(async()=>{
      await updates.install(async(state,file)=>{
        const d=vault?await drafts.list():null;
        if(d&&(d.damaged||d.notice||d.items.length))throw Error('仍有待处理草稿，请先处理后重试');
        if(syncManager?.busy||syncManager?.blocked||jobs?.active)throw Error('后台工作尚未结束，请稍后安装');
        await themeWrite;
        const profile=app.getPath('userData');
        if(state.prefs.backup)await preserveProfile(profile,app.getVersion(),programPath(),true);
        const launch=await prepareHelper(profile,programPath(),state,file);
        return async()=>{await launch();updating=true};
      });
    });
    if(updating&&window){
      syncManager?.stop();stopTaskWatch?.();await jobs?.close();
      canClose=true;
      for(const id of auxiliary.keys())dropPane(id);
      window.close();
    }
    return updates.state;
  });
  handle('network:get',networkSettings);
  handle('network:save',async(value:NetworkSettings)=>{
    const prefs=validateNetwork(value);
    await write(networkFile(),prefs);
    configureNetwork(prefs);
  });
  handle('network:test',testNetwork);
  handle('about:check',(url:string)=>usingRoute(networkSettings(),send=>checkRelease(url,app.getVersion(),send)));
  handle('about:verify',async(digest:string)=>{
    const chosen=await dialog.showOpenDialog(window!,{title:'选择需要校验的安装包或 ZIP',properties:['openFile'],filters:[{name:'DotMorn One',extensions:['exe','zip']}]});
    return chosen.canceled?null:verifyArtifact(chosen.filePaths[0],digest);
  });
  handle('work:editorClipboard',(action:unknown)=>{
    const target=BrowserWindow.getFocusedWindow();
    if(!target||target!==window&&![...auxiliary.values()].some(p=>p.child===target))throw Error('请先切回应用');
    if(action!=='copy'&&action!=='cut'&&action!=='paste')throw Error('无效的剪贴板操作');
    target.webContents[action]();
  });
  handle('files:folder', (root: string, folder: string, name: string) =>
    mutate(() => currentFiles(root).createFolder(folder, name)));
  handle('files:preview-move', (root: string, request: MoveRequest) =>
    mutate(() => currentFiles(root).previewMove(request)));
  handle('files:move', (root: string, token: string) => mutate(async () => {
    const result = await currentFiles(root).move(token);
    await moveDrafts(result.from,result.to);
    await refreshAfterFileChange().catch(() => {});
    return result;
  }));
  handle('files:trash', (root: string, file: string) => mutate(async () => {
    const trashId = await currentFiles(root).trash(file);
    await moveDrafts(file,file,trashId);
    await refreshAfterFileChange().catch(() => {});
  }));
  handle('files:list-trash', (root: string) => mutate(() => currentFiles(root).listTrash()));
  handle('files:purge-trash', (root: string, item: TrashItem) => mutate(() => currentFiles(root).purgeTrash(item)));
  handle('files:restore-trash', (root: string, id: string, alternate?: string) => mutate(async () => {
    const file = await currentFiles(root).restoreTrash(id, alternate);
    await moveDrafts('',file,undefined,id);
    await refreshAfterFileChange().catch(() => {});
    return file;
  }));
  handle('files:beginAssets',(root,note,items,rule,options)=>{currentFiles(root);return startBatch(getVault(),note,items,rule,options)});
  handle('files:assetChunk',(id,i,data)=>chunk(getVault(),id,i,data));
  handle('files:finishAssets',id=>mutate(()=>finishBatch(getVault(),id,async message=>
    (await dialog.showMessageBox(window!,{message,buttons:['确定','取消'],cancelId:1})).response===0)));
  handle('files:cancelAssets',id=>discard(id));
  handle('files:assetView',(root,p,info)=>{currentFiles(root);if(!assetGroup(p))throw Error('无效附件');return attachmentPreview(getVault(),p,info)});
  handle('files:assetSave',async(root,p)=>{
    currentFiles(root);if(!assetGroup(p))throw Error('无效附件');
    const file=await getVault().resolve(p);
    const picked=await dialog.showSaveDialog(window!,{defaultPath:path.basename(p)});
    if(!picked.canceled&&picked.filePath){
      if(path.extname(picked.filePath).toLowerCase()!==path.extname(p).toLowerCase())throw Error('请保留原扩展名');
      await fs.copyFile(file,picked.filePath,constants.COPYFILE_EXCL);
    }
  });
  handle('files:open-attachment', async (note: string, href: string) => {
    const file = await attachmentFile(getVault(), note, href);
    if (!file) throw new Error('找不到可打开的附件。');
    if(restricted(file))throw Error('此类型仅支持安全预览或定位文件');
    const error = await shell.openPath(file);
    if (error) throw new Error('无法使用系统默认应用打开此附件。');
  });
  handle('vault:image', (note: string, source: string) => getVault().image(note, source));
  handle('link:open', async (url: string) => {
    const target = new URL(url);
    if (target.protocol === 'https:' || target.protocol === 'http:') await shell.openExternal(target.href);
  });
}

protocol.registerSchemesAsPrivileged([{scheme:'dt-media',privileges:{standard:true,secure:true,stream:true}}]);
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    tray?.restore();
  });
  app.whenReady().then(async () => {
    void refreshShortcutIcons().catch(() => console.warn('无法检查 Windows 快捷方式'));
    protocol.handle('dt-media',req=>serveMedia(req,getVault()).catch(()=>new Response(null,{status:404})));
    profileStatus=await preserveProfile(app.getPath('userData'),app.getVersion(),programPath()).catch(()=>'配置副本未完成，请在升级前手动保留整个配置目录。');
    theme = await loadTheme();
    quickAddSettings = await loadQuickAddSettings();
    applyQuickAddShortcut();
    await prepareMcp(app.getPath('userData')).catch(()=>console.warn('MCP 组件更新失败，请关闭客户端后在设置中测试服务。'));
    const kind=await packageKind(app.isPackaged,process.execPath,programPath());
    const networkSession=electronSession.fromPartition('dotmorn-one-network');
    const resolve=async(url:string)=>networkSession.resolveProxy(url);
    try{
      configureNetwork(await readConfig(networkFile(),defaults),resolve);
    }catch{
      configureNetwork({...defaults,mode:'direct'},resolve);
      console.warn('网络配置读取失败，暂用直连');
    }
    updates=new Updates(app.getPath('userData'),app.getVersion(),kind,DOTTASK_UPDATE_PUBLIC_KEY,state=>{
      if(!window||window.isDestroyed())return;
      window.webContents.send('updates:status',state);
      if(tray)tray.updateVersion=['ready','deferred'].includes(state.stage)?state.release?.version:undefined;
      if(state.stage==='ready'&&(!window.isVisible()||window.isMinimized())&&UpdateNotification.isSupported()){
        const notice=new UpdateNotification({title:'DotMorn One 更新已就绪',body:'打开应用确认是否安装 v'+state.release?.version});
        notice.on('click',()=>tray?.restore());notice.show();
      }
    });
    await updates.init().catch(()=>{updates.state.prefs.mode='manual';updates.state.stage='failed';updates.state.message='更新配置读取失败，请检查应用目录权限'});
    registerHandlers();
    Menu.setApplicationMenu(null);
    try{const raw=JSON.parse(await fs.readFile(framesFile(),'utf8'));if(raw&&typeof raw==='object'&&!Array.isArray(raw))frames=raw}catch{}
    window = new BrowserWindow({
      show:false,icon: windowIcon,
      ...placeWindow(true),
      minWidth: 820,
      minHeight: 540,
      backgroundColor: themeColors[theme].paper,
      titleBarStyle: 'hidden',
      titleBarOverlay: process.platform === 'win32' ? false : overlayFor(theme),
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    // 只允许主页面为当前库请求的一次性空白视图。文件 IPC 仍只接受主页面。
    configureTaskbar(window);
    watchWindow(window,'main');
    tray=new DesktopTray(window,trayIcon,()=>Array.from(auxiliary.values()).flatMap(p=>p.child?[p.child]:[]),()=>{
      const now=new Date();
      const date=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
      return {root:vault?.root||'',theme,counts:knowledge?.taskDeadlineCounts(date)};
    },requestExit);
    if(updates.state.stage==='ready')tray.updateVersion=updates.state.release?.version;
    if(!tray.quiet)window.show();
    app.once('will-quit',()=>{void updates.close()});
    app.once('will-quit',()=>jobs?.close());
    app.on('before-quit',event=>{
      if(!canClose&&window&&!window.isDestroyed()&&!window.webContents.isCrashed()){
        event.preventDefault();tray?.quit();
      }
    });
    if (process.platform === 'win32') {
      const notifyMaximized = () => window?.webContents.send('window:maximized-changed', window.isMaximized());
      window.on('maximize', notifyMaximized);
      window.on('unmaximize', notifyMaximized);
      window.on('restore', notifyMaximized);
    }
    screen.on('display-removed',()=>{for(const w of BrowserWindow.getAllWindows())if(!w.isDestroyed()&&!w.isAlwaysOnTop())w.setBounds(fitBounds(w.getNormalBounds(),screen.getAllDisplays().map(s=>s.workArea),w===window))});
    window.webContents.setWindowOpenHandler(({url,frameName})=>{
      const slot=auxiliary.get(frameName);
      if(url!=='about:blank'|| !slot || slot.child || slot.root!==vault?.root)return {action:'deny'};
      return {action:'allow',overrideBrowserWindowOptions:{icon:windowIcon,minWidth:480,minHeight:360,...placeWindow(false,[...auxiliary.keys()].indexOf(frameName)),
        autoHideMenuBar:true,backgroundColor:themeColors[theme].paper}};
    });
    window.webContents.on('did-create-window',(child,{frameName})=>{
      const pane=auxiliary.get(frameName);
      if(!pane){child.destroy();return}
      if(window&&!window.isVisible())child.once('show',()=>{if(window&&!window.isVisible())tray?.hide()});
      configureTaskbar(child);
      pane.child=child;watchWindow(child,'pane'+[...auxiliary.keys()].indexOf(frameName));
      child.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      child.webContents.on('will-navigate',event=>event.preventDefault());
      child.on('close',event=>{
        if(!canClose && window && !window.isDestroyed()){
          event.preventDefault();window.webContents.send('pane-close',frameName);
        }
      });
      child.on('closed',()=>auxiliary.delete(frameName));
    });
    window.webContents.on('render-process-gone',()=>{for(const id of auxiliary.keys())dropPane(id)});
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    window.on('close', (event) => {
      if (canClose || !window || window.webContents.isCrashed()) return;
      event.preventDefault();
      if(tray?.closeToTray)tray.hide();else tray?.quit();
    });
    function requestExit(){
      if (!window || window.isDestroyed() || closeTimer) return;
      window.webContents.send('window:request-close');
      closeTimer = setTimeout(() => {
        closeTimer = undefined;
      }, 600);
    }
    ipcMain.on('window:allow-close', (event) => {
      if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return;
      syncManager?.stop();
      const closing = window;
      void Promise.all([themeWrite,mutation]).then(async () => {
        stopTaskWatch?.();await jobs?.close();
        if (closing.isDestroyed()) return;
        canClose = true;
        for(const id of auxiliary.keys())dropPane(id);
        closing.close();
      });
    });
    const reminderTimer = setInterval(()=>{tray?.refresh();requestTaskReminderCheck()}, 15000);
    const automatic=()=>{const target=vault;if(target&&!jobs?.active)void mutate(async()=>{if(vault===target)await history.automatic()}).catch(()=>{})};
    const backupTimer=setInterval(automatic,30*60*1000);
    const resume=()=>{if(window&&!window.isDestroyed())window.webContents.send('window:resume')};
    powerMonitor.on('resume',resume);
    powerMonitor.on('resume',automatic);
    app.once('will-quit',()=>{
      clearInterval(backupTimer);powerMonitor.off('resume',automatic);powerMonitor.off('resume',resume);
    });
    powerMonitor.on('resume', requestTaskReminderCheck);
    app.once('will-quit', () => {
      clearInterval(reminderTimer);
      powerMonitor.off('resume', requestTaskReminderCheck);
      globalShortcut.unregisterAll();
    });
    await window.loadFile(path.join(__dirname, '..', 'index.html'));
    updates.start();
  }).catch((error) => {
    dialog.showErrorBox('DotMorn One 无法启动', String(error));
    app.exit(1);
  });
  app.on('window-all-closed', () => app.quit());
}
