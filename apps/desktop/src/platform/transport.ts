import type { DesktopApi, TaskDeadlineFilter } from '../shared/contracts.ts';

/** Never expose this transport to a webview. Only the fixed commands below may cross the boundary. */
export interface Transport {
  invoke<T>(channel:string,...args:unknown[]):Promise<T>;
  on(channel:string,handler:(event:unknown,...args:any[])=>void):void;
  removeListener(channel:string,handler:(event:unknown,...args:any[])=>void):void;
  send(channel:string):void;
}
export function createDesktopApi(ipc:Transport,controls:boolean):DesktopApi {
  return {
    getTray:()=>ipc.invoke('tray:get'),
    setTray:value=>ipc.invoke('tray:set',value),
    trayStatus:value=>ipc.invoke('tray:status',value),
    trayAuto:()=>ipc.invoke('tray:auto'),
    onTrayBackground:cb=>{
      const listener=(_:unknown,allowed:boolean)=>cb(allowed);
      ipc.on('tray:background',listener);
      return ()=>{ipc.removeListener('tray:background',listener)};
    },
    onTrayAction:cb=>{
      const listener=(_:unknown,cmd:Parameters<typeof cb>[0])=>cb(cmd);
      ipc.on('tray:action',listener);
      return ()=>{ipc.removeListener('tray:action',listener)};
    },
    mcp:request=>ipc.invoke('mcp:manage',request),
    reportEditing:(root,paths)=>ipc.invoke('mcp:editing',root,paths),
    background:(id,version,action)=>ipc.invoke('library:jobs',id,version,action),
    prioritize:folder=>ipc.invoke('library:prioritize',folder),
    cancelSearch:()=>ipc.invoke('library:cancel'),
    onIndexChanged:cb=>{
      const notify=(_:unknown,root:string)=>cb(root);
      ipc.on('knowledge:changed',notify);
      return ()=>{ipc.removeListener('knowledge:changed',notify)};
    },
    onVaultSaved:cb=>{
      const notify=(_:unknown,root:string)=>cb(root);
      ipc.on('sync:saved',notify);
      return ()=>{ipc.removeListener('sync:saved',notify)};
    },
    sync:(root,request)=>ipc.invoke('sync:run',root,request),
    editorClipboard:action=>ipc.invoke('work:editorClipboard',action),
    getNetwork:()=>ipc.invoke('network:get'),
    saveNetwork:value=>ipc.invoke('network:save',value),
    testNetwork:value=>ipc.invoke('network:test',value),
    updateCommand:(cmd,prefs)=>ipc.invoke('updates:command',cmd,prefs),
    onUpdate:callback=>{
      const listener=(_:unknown,state:import('../shared/update.ts').Status)=>callback(state);
      ipc.on('updates:status',listener);
      return ()=>{ipc.removeListener('updates:status',listener)};
    },
    about:()=>ipc.invoke('about:details'),
    updateInfo:url=>ipc.invoke('about:check',url),
    verifyFile:digest=>ipc.invoke('about:verify',digest),
    transfer:(root,r)=>ipc.invoke('work:transfer',root,r),
    snooze:(root,date)=>ipc.invoke('task-reminder:snooze',root,date),
    layout:(root,s)=>ipc.invoke('layout:load',root,s),
    resetWindows:()=>ipc.invoke('layout:reset'),
    batchReplace:(root,input,open)=>ipc.invoke('work:replace',root,input,open),
    catalog:(root,deep)=>ipc.invoke('files:catalog',root,deep),
    pdfData:(root,path)=>ipc.invoke('files:pdf',root,path),
    copyCode: (text) => ipc.invoke('work:copyCode', text),
    cloneVault: (remote) => ipc.invoke('work:cloneVault', remote),
    backups: (root,input) => ipc.invoke('work:backups', root,input),
    batchTasks: (root,items,op,token) => ipc.invoke('work:batchTasks', root,items,op,token),
    closeLibrary:(id,remove)=>ipc.invoke('work:closeLibrary',id,remove),
    libraryFolder:(id,cache)=>ipc.invoke('work:libraryFolder',id,cache),
    indexPrefs:(id,value)=>ipc.invoke('work:indexPrefs',id,value),
    orphanCaches:()=>ipc.invoke('work:orphanCaches'),
    clearIndex:id=>ipc.invoke('work:clearIndex',id),
    unavailableLibraries:()=>ipc.invoke('work:unavailable'),
    openRecent: (target) => ipc.invoke('work:openRecent', target),
    recentVaults: (remove) => ipc.invoke('work:recentVaults', remove),
    query: (q,t,f,d,n,sort) => ipc.invoke('work:query', q,t,f,d,n,sort),
    onPaneClose:fn=>{
      const listener=(_:unknown,id:string)=>fn(id);
      ipc.on('pane-close',listener);return ()=>{ipc.removeListener('pane-close',listener)};
    },
    dropPane: (id) => ipc.invoke('work:dropPane', id),
    reservePane: (root) => ipc.invoke('work:reservePane', root),
    fileDates: (root) => ipc.invoke('work:fileDates', root),
    fileTool: (root, file, tool) => ipc.invoke('work:fileTool', root, file, tool),
    getTheme: () => ipc.invoke('appearance:get'),
    setTheme: (theme) => ipc.invoke('appearance:set', theme),
    restore: () => ipc.invoke('vault:restore'),
    choose: (create) => ipc.invoke('vault:choose',create),
    saveSession: (root, session) => ipc.invoke('vault:save-session', root, session),
    list: () => ipc.invoke('vault:list'),
    read: (path) => ipc.invoke('vault:read', path),
    create: (name, text, template, folder) => ipc.invoke('vault:create', name, text, template, folder),
    createFolder: (root, folder, name) => ipc.invoke('files:folder', root, folder, name),
    previewMove: (root, request) => ipc.invoke('files:preview-move', root, request),
    move: (root, token) => ipc.invoke('files:move', root, token),
    trash: (root, path) => ipc.invoke('files:trash', root, path),
    listTrash: (root) => ipc.invoke('files:list-trash', root),
    purgeTrash: (root, item) => ipc.invoke('files:purge-trash', root, item),
    restoreTrash: (root, id, alternate) => ipc.invoke('files:restore-trash', root, id, alternate),
    beginAssets:(...a)=>ipc.invoke('files:beginAssets',...a),
    assetChunk:(...a)=>ipc.invoke('files:assetChunk',...a),
    finishAssets:(...a)=>ipc.invoke('files:finishAssets',...a),
    cancelAssets:(...a)=>ipc.invoke('files:cancelAssets',...a),
    assetView:(...a)=>ipc.invoke('files:assetView',...a),
    assetSave:(...a)=>ipc.invoke('files:assetSave',...a),
    openAttachment: (note, href) => ipc.invoke('files:open-attachment', note, href),
    today: (template) => ipc.invoke('vault:today', template),
    createCanvas: (name, content, folder) => ipc.invoke('vault:create-canvas', name, content, folder),
    createBase: (root, name, folder) => ipc.invoke('base:create', root, name, folder),
    readBaseView: (root, path, view) => ipc.invoke('base:view', root, path, view),
    readBaseEditor: (root, path, view) => ipc.invoke('base:edit-state', root, path, view),
    previewBaseEdit: (request) => ipc.invoke('base:preview-edit', request),
    saveBaseEdit: (request) => ipc.invoke('base:save-edit', request),
    manageBaseView: (request) => ipc.invoke('base:manage-view', request),
    graph: () => ipc.invoke('knowledge:graph'),
    gitState: () => ipc.invoke('git:state'),
    gitDiff: (path) => ipc.invoke('git:diff', path),
    gitConflict: (root, path) => ipc.invoke('git:conflict', root, path),
    gitResolveConflict: (root, resolution) => ipc.invoke('git:resolve-conflict', root, resolution),
    gitHistory: (root, file) => ipc.invoke('git:history', root, file),
    gitHistoryVersion: (root, file, commit) => ipc.invoke('git:history-version', root, file, commit),
    gitAct: (action, value) => ipc.invoke('git:act', action, value),
    indexState: () => ipc.invoke('knowledge:state'),
    statistics:(root,request)=>ipc.invoke('knowledge:statistics',root,request),
    tasks: (root) => ipc.invoke('knowledge:tasks', root),
    noteProperties: (root) => ipc.invoke('knowledge:properties', root),
    readNoteProperty: (root, file, field) => ipc.invoke('knowledge:read-property', root, file, field),
    setNoteProperty: (change) => ipc.invoke('knowledge:set-property', change),
    batchSetNoteProperty: (change) => ipc.invoke('knowledge:batch-set-property', change),
    getPropertyViews: (root) => ipc.invoke('properties:views', root),
    changePropertyViews: (root, action) => ipc.invoke('properties:change-view', root, action),
    setTask: (change) => ipc.invoke('knowledge:set-task', change),
    createInboxTask: (root, task) => ipc.invoke('knowledge:create-inbox-task', root, task),
    editInboxTask: (change) => ipc.invoke('knowledge:edit-inbox-task', change),
    editTask: (change) => ipc.invoke('knowledge:edit-task', change),
    deleteInboxTask: (change) => ipc.invoke('knowledge:delete-inbox-task', change),
    moveInboxTask: (change) => ipc.invoke('knowledge:move-inbox-task', change),
    clearInboxCompleted: (root, revision, file) => ipc.invoke('knowledge:clear-inbox-completed', root, revision, file),
    importInboxTasks: (root, tasks) => ipc.invoke('knowledge:import-inbox-tasks', root, tasks),
    getTaskQuickAdd: () => ipc.invoke('task-quick-add:get'),
    setTaskQuickAdd: (settings) => ipc.invoke('task-quick-add:set', settings),
    onQuickAddTask: (callback) => {
      const listener = () => callback();
      ipc.on('task:quick-add', listener);
      return () => ipc.removeListener('task:quick-add', listener);
    },
    getTaskReminder: (root) => ipc.invoke('task-reminder:get', root),
    setTaskReminder: (root, settings) => ipc.invoke('task-reminder:set', root, settings),
    dismissTaskReminder: (root, date) => ipc.invoke('task-reminder:dismiss', root, date),
    onTaskReminder: (callback) => {
      const listener = (_event: unknown, state: Awaited<ReturnType<DesktopApi['getTaskReminder']>>) => callback(state);
      ipc.on('task-reminder:changed', listener);
      return () => ipc.removeListener('task-reminder:changed', listener);
    },
    getWindowsTaskNotificationStatus: (root) => ipc.invoke('task-notification:status', root),
    configureWindowsTaskNotification: (root) => ipc.invoke('task-notification:configure', root),
    testWindowsTaskNotification: (root) => ipc.invoke('task-notification:test', root),
    onOpenTaskReminder: (callback) => {
      const listener = (_event: unknown, root: string, filter: TaskDeadlineFilter | null) => callback(root, filter);
      ipc.on('task-reminder:open', listener);
      return () => ipc.removeListener('task-reminder:open', listener);
    },
    scanBrokenLinks: (root) => ipc.invoke('files:scan-broken-links', root),
    fixBrokenLinks: (root, fingerprint, fixes) => ipc.invoke('files:fix-broken-links', root, fingerprint, fixes),
    search: (query, tag) => ipc.invoke('knowledge:search', query, tag),
    backlinks: (path) => ipc.invoke('knowledge:backlinks', path),
    save: (path, text, revision, root, automatic) => ipc.invoke('vault:save', path, text, revision, root, automatic),
    onSystemResume: callback=>{
      const listener=()=>callback();
      ipc.on('window:resume',listener);
      return ()=>ipc.removeListener('window:resume',listener);
    },
    saveInfo:(root,file)=>ipc.invoke('drafts:info',root,file),
    getSaveSettings: () => ipc.invoke('drafts:settings'),
    setSaveSettings: settings => ipc.invoke('drafts:configure',settings),
    writeDraft: (root,item) => ipc.invoke('drafts:write',root,item),
    clearDraft: (root,key) => ipc.invoke('drafts:clear',root,key),
    listDrafts: root => ipc.invoke('drafts:list',root),
    readDraft: (root,key) => ipc.invoke('drafts:preview',root,key),
    resolveDraft: (root,key,action) => ipc.invoke('drafts:resolve',root,key,action),
    image: (note, source) => ipc.invoke('vault:image', note, source),
    openLink: (url) => ipc.invoke('link:open', url),
    windowControls: controls ? {
      minimize: () => ipc.invoke('window:minimize'),
      toggleMaximize: () => ipc.invoke('window:toggle-maximize'),
      close: () => ipc.invoke('window:close'),
      isMaximized: () => ipc.invoke('window:is-maximized'),
      onMaximizedChange: (callback) => {
        const listener = (_event: unknown, maximized: boolean) => callback(maximized);
        ipc.on('window:maximized-changed', listener);
        return () => ipc.removeListener('window:maximized-changed', listener);
      },
    } : undefined,
    onCloseRequested: (callback) => {
      const listener = () => callback();
      ipc.on('window:request-close', listener);
      return () => ipc.removeListener('window:request-close', listener);
    },
    allowClose: () => ipc.send('window:allow-close'),
  };
}
