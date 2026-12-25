import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopApi, TaskDeadlineFilter } from '../shared/contracts.ts';

const desktop: DesktopApi = {
  getTray:()=>ipcRenderer.invoke('tray:get'),
  setTray:value=>ipcRenderer.invoke('tray:set',value),
  trayStatus:value=>ipcRenderer.invoke('tray:status',value),
  trayAuto:()=>ipcRenderer.invoke('tray:auto'),
  onTrayBackground:cb=>{
    const listener=(_:unknown,allowed:boolean)=>cb(allowed);
    ipcRenderer.on('tray:background',listener);
    return ()=>{ipcRenderer.off('tray:background',listener)};
  },
  onTrayAction:cb=>{
    const listener=(_:unknown,cmd:Parameters<typeof cb>[0])=>cb(cmd);
    ipcRenderer.on('tray:action',listener);
    return ()=>{ipcRenderer.off('tray:action',listener)};
  },
  mcp:request=>ipcRenderer.invoke('mcp:manage',request),
  reportEditing:(root,paths)=>ipcRenderer.invoke('mcp:editing',root,paths),
  background:(id,version,action)=>ipcRenderer.invoke('library:jobs',id,version,action),
  prioritize:folder=>ipcRenderer.invoke('library:prioritize',folder),
  cancelSearch:()=>ipcRenderer.invoke('library:cancel'),
  onIndexChanged:cb=>{
    const notify=(_:unknown,root:string)=>cb(root);
    ipcRenderer.on('knowledge:changed',notify);
    return ()=>{ipcRenderer.removeListener('knowledge:changed',notify)};
  },
  onVaultSaved:cb=>{
    const notify=(_:unknown,root:string)=>cb(root);
    ipcRenderer.on('sync:saved',notify);
    return ()=>{ipcRenderer.removeListener('sync:saved',notify)};
  },
  sync:(root,request)=>ipcRenderer.invoke('sync:run',root,request),
  editorClipboard:action=>ipcRenderer.invoke('work:editorClipboard',action),
  getNetwork:()=>ipcRenderer.invoke('network:get'),
  saveNetwork:value=>ipcRenderer.invoke('network:save',value),
  testNetwork:value=>ipcRenderer.invoke('network:test',value),
  updateCommand:(cmd,prefs)=>ipcRenderer.invoke('updates:command',cmd,prefs),
  onUpdate:callback=>{
    const listener=(_:unknown,state:import('../shared/update.ts').Status)=>callback(state);
    ipcRenderer.on('updates:status',listener);
    return ()=>{ipcRenderer.removeListener('updates:status',listener)};
  },
  about:()=>ipcRenderer.invoke('about:details'),
  updateInfo:url=>ipcRenderer.invoke('about:check',url),
  verifyFile:digest=>ipcRenderer.invoke('about:verify',digest),
  transfer:(root,r)=>ipcRenderer.invoke('work:transfer',root,r),
  snooze:(root,date)=>ipcRenderer.invoke('task-reminder:snooze',root,date),
  layout:(root,s)=>ipcRenderer.invoke('layout:load',root,s),
  resetWindows:()=>ipcRenderer.invoke('layout:reset'),
  batchReplace:(root,input,open)=>ipcRenderer.invoke('work:replace',root,input,open),
  catalog:(root,deep)=>ipcRenderer.invoke('files:catalog',root,deep),
  pdfData:(root,path)=>ipcRenderer.invoke('files:pdf',root,path),
  copyCode: (text) => ipcRenderer.invoke('work:copyCode', text),
  cloneVault: (remote) => ipcRenderer.invoke('work:cloneVault', remote),
  backups: (root,input) => ipcRenderer.invoke('work:backups', root,input),
  batchTasks: (root,items,op,token) => ipcRenderer.invoke('work:batchTasks', root,items,op,token),
  closeLibrary:(id,remove)=>ipcRenderer.invoke('work:closeLibrary',id,remove),
  libraryFolder:(id,cache)=>ipcRenderer.invoke('work:libraryFolder',id,cache),
  indexPrefs:(id,value)=>ipcRenderer.invoke('work:indexPrefs',id,value),
  orphanCaches:()=>ipcRenderer.invoke('work:orphanCaches'),
  clearIndex:id=>ipcRenderer.invoke('work:clearIndex',id),
  unavailableLibraries:()=>ipcRenderer.invoke('work:unavailable'),
  openRecent: (target) => ipcRenderer.invoke('work:openRecent', target),
  recentVaults: (remove) => ipcRenderer.invoke('work:recentVaults', remove),
  query: (q,t,f,d,n,sort) => ipcRenderer.invoke('work:query', q,t,f,d,n,sort),
  onPaneClose:fn=>{
    const listener=(_:unknown,id:string)=>fn(id);
    ipcRenderer.on('pane-close',listener);return ()=>{ipcRenderer.removeListener('pane-close',listener)};
  },
  dropPane: (id) => ipcRenderer.invoke('work:dropPane', id),
  reservePane: (root) => ipcRenderer.invoke('work:reservePane', root),
  fileDates: (root) => ipcRenderer.invoke('work:fileDates', root),
  fileTool: (root, file, tool) => ipcRenderer.invoke('work:fileTool', root, file, tool),
  getTheme: () => ipcRenderer.invoke('appearance:get'),
  setTheme: (theme) => ipcRenderer.invoke('appearance:set', theme),
  restore: () => ipcRenderer.invoke('vault:restore'),
  choose: (create) => ipcRenderer.invoke('vault:choose',create),
  saveSession: (root, session) => ipcRenderer.invoke('vault:save-session', root, session),
  list: () => ipcRenderer.invoke('vault:list'),
  read: (path) => ipcRenderer.invoke('vault:read', path),
  create: (name, text, template, folder) => ipcRenderer.invoke('vault:create', name, text, template, folder),
  createFolder: (root, folder, name) => ipcRenderer.invoke('files:folder', root, folder, name),
  previewMove: (root, request) => ipcRenderer.invoke('files:preview-move', root, request),
  move: (root, token) => ipcRenderer.invoke('files:move', root, token),
  trash: (root, path) => ipcRenderer.invoke('files:trash', root, path),
  listTrash: (root) => ipcRenderer.invoke('files:list-trash', root),
  purgeTrash: (root, item) => ipcRenderer.invoke('files:purge-trash', root, item),
  restoreTrash: (root, id, alternate) => ipcRenderer.invoke('files:restore-trash', root, id, alternate),
  beginAssets:(...a)=>ipcRenderer.invoke('files:beginAssets',...a),
  assetChunk:(...a)=>ipcRenderer.invoke('files:assetChunk',...a),
  finishAssets:(...a)=>ipcRenderer.invoke('files:finishAssets',...a),
  cancelAssets:(...a)=>ipcRenderer.invoke('files:cancelAssets',...a),
  assetView:(...a)=>ipcRenderer.invoke('files:assetView',...a),
  assetSave:(...a)=>ipcRenderer.invoke('files:assetSave',...a),
  openAttachment: (note, href) => ipcRenderer.invoke('files:open-attachment', note, href),
  today: (template) => ipcRenderer.invoke('vault:today', template),
  createCanvas: (name, content, folder) => ipcRenderer.invoke('vault:create-canvas', name, content, folder),
  createBase: (root, name, folder) => ipcRenderer.invoke('base:create', root, name, folder),
  readBaseView: (root, path, view) => ipcRenderer.invoke('base:view', root, path, view),
  readBaseEditor: (root, path, view) => ipcRenderer.invoke('base:edit-state', root, path, view),
  previewBaseEdit: (request) => ipcRenderer.invoke('base:preview-edit', request),
  saveBaseEdit: (request) => ipcRenderer.invoke('base:save-edit', request),
  manageBaseView: (request) => ipcRenderer.invoke('base:manage-view', request),
  graph: () => ipcRenderer.invoke('knowledge:graph'),
  gitState: () => ipcRenderer.invoke('git:state'),
  gitDiff: (path) => ipcRenderer.invoke('git:diff', path),
  gitConflict: (root, path) => ipcRenderer.invoke('git:conflict', root, path),
  gitResolveConflict: (root, resolution) => ipcRenderer.invoke('git:resolve-conflict', root, resolution),
  gitHistory: (root, file) => ipcRenderer.invoke('git:history', root, file),
  gitHistoryVersion: (root, file, commit) => ipcRenderer.invoke('git:history-version', root, file, commit),
  gitAct: (action, value) => ipcRenderer.invoke('git:act', action, value),
  indexState: () => ipcRenderer.invoke('knowledge:state'),
  statistics:(root,request)=>ipcRenderer.invoke('knowledge:statistics',root,request),
  tasks: (root) => ipcRenderer.invoke('knowledge:tasks', root),
  noteProperties: (root) => ipcRenderer.invoke('knowledge:properties', root),
  readNoteProperty: (root, file, field) => ipcRenderer.invoke('knowledge:read-property', root, file, field),
  setNoteProperty: (change) => ipcRenderer.invoke('knowledge:set-property', change),
  batchSetNoteProperty: (change) => ipcRenderer.invoke('knowledge:batch-set-property', change),
  getPropertyViews: (root) => ipcRenderer.invoke('properties:views', root),
  changePropertyViews: (root, action) => ipcRenderer.invoke('properties:change-view', root, action),
  setTask: (change) => ipcRenderer.invoke('knowledge:set-task', change),
  createInboxTask: (root, task) => ipcRenderer.invoke('knowledge:create-inbox-task', root, task),
  editInboxTask: (change) => ipcRenderer.invoke('knowledge:edit-inbox-task', change),
  editTask: (change) => ipcRenderer.invoke('knowledge:edit-task', change),
  deleteInboxTask: (change) => ipcRenderer.invoke('knowledge:delete-inbox-task', change),
  moveInboxTask: (change) => ipcRenderer.invoke('knowledge:move-inbox-task', change),
  clearInboxCompleted: (root, revision, file) => ipcRenderer.invoke('knowledge:clear-inbox-completed', root, revision, file),
  importInboxTasks: (root, tasks) => ipcRenderer.invoke('knowledge:import-inbox-tasks', root, tasks),
  getTaskQuickAdd: () => ipcRenderer.invoke('task-quick-add:get'),
  setTaskQuickAdd: (settings) => ipcRenderer.invoke('task-quick-add:set', settings),
  onQuickAddTask: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('task:quick-add', listener);
    return () => ipcRenderer.removeListener('task:quick-add', listener);
  },
  getTaskReminder: (root) => ipcRenderer.invoke('task-reminder:get', root),
  setTaskReminder: (root, settings) => ipcRenderer.invoke('task-reminder:set', root, settings),
  dismissTaskReminder: (root, date) => ipcRenderer.invoke('task-reminder:dismiss', root, date),
  onTaskReminder: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, state: Awaited<ReturnType<DesktopApi['getTaskReminder']>>) => callback(state);
    ipcRenderer.on('task-reminder:changed', listener);
    return () => ipcRenderer.removeListener('task-reminder:changed', listener);
  },
  getWindowsTaskNotificationStatus: (root) => ipcRenderer.invoke('task-notification:status', root),
  configureWindowsTaskNotification: (root) => ipcRenderer.invoke('task-notification:configure', root),
  testWindowsTaskNotification: (root) => ipcRenderer.invoke('task-notification:test', root),
  onOpenTaskReminder: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, root: string, filter: TaskDeadlineFilter | null) => callback(root, filter);
    ipcRenderer.on('task-reminder:open', listener);
    return () => ipcRenderer.removeListener('task-reminder:open', listener);
  },
  scanBrokenLinks: (root) => ipcRenderer.invoke('files:scan-broken-links', root),
  fixBrokenLinks: (root, fingerprint, fixes) => ipcRenderer.invoke('files:fix-broken-links', root, fingerprint, fixes),
  search: (query, tag) => ipcRenderer.invoke('knowledge:search', query, tag),
  backlinks: (path) => ipcRenderer.invoke('knowledge:backlinks', path),
  save: (path, text, revision, root, automatic) => ipcRenderer.invoke('vault:save', path, text, revision, root, automatic),
  onSystemResume: callback=>{
    const listener=()=>callback();
    ipcRenderer.on('window:resume',listener);
    return ()=>ipcRenderer.removeListener('window:resume',listener);
  },
  saveInfo:(root,file)=>ipcRenderer.invoke('drafts:info',root,file),
  getSaveSettings: () => ipcRenderer.invoke('drafts:settings'),
  setSaveSettings: settings => ipcRenderer.invoke('drafts:configure',settings),
  writeDraft: (root,item) => ipcRenderer.invoke('drafts:write',root,item),
  clearDraft: (root,key) => ipcRenderer.invoke('drafts:clear',root,key),
  listDrafts: root => ipcRenderer.invoke('drafts:list',root),
  readDraft: (root,key) => ipcRenderer.invoke('drafts:preview',root,key),
  resolveDraft: (root,key,action) => ipcRenderer.invoke('drafts:resolve',root,key,action),
  image: (note, source) => ipcRenderer.invoke('vault:image', note, source),
  openLink: (url) => ipcRenderer.invoke('link:open', url),
  windowControls: process.platform === 'win32' ? {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizedChange: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(maximized);
      ipcRenderer.on('window:maximized-changed', listener);
      return () => ipcRenderer.removeListener('window:maximized-changed', listener);
    },
  } : undefined,
  onCloseRequested: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('window:request-close', listener);
    return () => ipcRenderer.removeListener('window:request-close', listener);
  },
  allowClose: () => ipcRenderer.send('window:allow-close'),
};

contextBridge.exposeInMainWorld('desktop', desktop);
