import type {DesktopApi} from '../shared/contracts.ts';

/** One contract per domain. Both hosts must implement exactly the same method signatures. */
export const domains = {
  workspace: ['restore', 'choose', 'saveSession', 'layout', 'resetWindows', 'closeLibrary', 'libraryFolder', 'unavailableLibraries', 'openRecent', 'recentVaults', 'onPaneClose', 'dropPane', 'reservePane'],
  vault: ['list', 'read', 'create', 'createFolder', 'previewMove', 'move', 'trash', 'listTrash', 'purgeTrash', 'restoreTrash', 'today', 'createCanvas', 'save', 'fileDates', 'fileTool'],
  attachments: ['pdfData', 'beginAssets', 'assetChunk', 'finishAssets', 'cancelAssets', 'assetView', 'assetSave', 'openAttachment', 'image'],
  knowledge: ['graph', 'noteProperties', 'readNoteProperty', 'setNoteProperty', 'batchSetNoteProperty', 'getPropertyViews', 'changePropertyViews', 'scanBrokenLinks', 'fixBrokenLinks', 'search', 'backlinks', 'query', 'catalog', 'batchReplace'],
  bases: ['createBase', 'readBaseView', 'readBaseEditor', 'previewBaseEdit', 'saveBaseEdit', 'manageBaseView'],
  tasks: ['batchTasks', 'tasks', 'setTask', 'createInboxTask', 'editInboxTask', 'editTask', 'deleteInboxTask', 'moveInboxTask', 'clearInboxCompleted', 'importInboxTasks'],
  statistics: ['statistics'],
  reminders: ['getTaskQuickAdd', 'setTaskQuickAdd', 'onQuickAddTask', 'getTaskReminder', 'setTaskReminder', 'dismissTaskReminder', 'onTaskReminder', 'getWindowsTaskNotificationStatus', 'configureWindowsTaskNotification', 'testWindowsTaskNotification', 'onOpenTaskReminder', 'snooze'],
  library: ['background', 'prioritize', 'cancelSearch', 'onIndexChanged', 'indexState', 'indexPrefs', 'orphanCaches', 'clearIndex'],
  history: ['saveInfo', 'getSaveSettings', 'setSaveSettings', 'writeDraft', 'clearDraft', 'listDrafts', 'readDraft', 'resolveDraft', 'backups', 'transfer'],
  sync: ['sync', 'cloneVault', 'gitState', 'gitDiff', 'gitConflict', 'gitResolveConflict', 'gitHistory', 'gitHistoryVersion', 'gitAct', 'onVaultSaved', 'getNetwork', 'saveNetwork', 'testNetwork'],
  integrations: ['mcp', 'reportEditing'],
  updates: ['updateCommand', 'onUpdate', 'about', 'updateInfo', 'verifyFile'],
  shell: ['getTray', 'setTray', 'trayStatus', 'trayAuto', 'onTrayBackground', 'onTrayAction', 'editorClipboard', 'copyCode', 'getTheme', 'setTheme', 'onSystemResume', 'openLink', 'windowControls', 'onCloseRequested', 'allowClose'],
} as const satisfies Record<string, readonly (keyof DesktopApi)[]>;
type Domains=typeof domains;
export type Platform = {
  [D in keyof Domains]: Pick<DesktopApi,Domains[D][number]>
} & {readonly desktop:DesktopApi};
type EveryMethod = Exclude<keyof DesktopApi,Domains[keyof Domains][number]> extends never ? true : never;

export function bindPlatform(desktop:DesktopApi): Platform {
  const complete:EveryMethod=true;
  if(!complete) throw new Error('平台接口不完整');
  const entries=Object.entries(domains).map(([domain,names])=>[
    domain, Object.freeze(Object.fromEntries(names.map(name=>[name,desktop[name]]))),
  ]);
  return Object.freeze({...Object.fromEntries(entries),desktop}) as Platform;
}
