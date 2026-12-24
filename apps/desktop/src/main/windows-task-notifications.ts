import { app, Notification, shell } from 'electron';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { programPath } from './program-path.ts';
import type { TaskDeadlineCounts, WindowsTaskNotificationStatus } from '../shared/contracts.ts';

import { windowsAppId as appId } from './windows-identity.ts';
const activator = '{D46A8124-E62E-4084-A7B7-BC4A52B407C3}';
const shortcutName = 'DotTask - 到期提醒.lnk';
const active = new Map<'test' | 'reminder', Notification>();

function available() {
  return process.platform === 'win32' && app.isPackaged && Notification.isSupported();
}

export function registerTaskNotificationIdentity() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  app.setAppUserModelId(appId);
  app.setToastActivatorCLSID(activator);
}

function shortcutPath() {
  return path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', shortcutName);
}

function isOwned(link: Electron.ShortcutDetails) {
  return link.appUserModelId === appId && link.toastActivatorClsid?.toUpperCase() === activator;
}

function shortcutIcon() {
  const target = programPath();
  const icon = path.join(__dirname, 'dottask.ico');
  // Portable launches extract resources into a temporary directory.
  return target === process.execPath && existsSync(icon) ? icon : target;
}

function matchesIcon(link: Electron.ShortcutDetails) {
  return link.icon?.toLowerCase() === shortcutIcon().toLowerCase() && link.iconIndex === 0;
}

export async function refreshShortcutIcons() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const reminder = shortcutPath();
  const files = [reminder, path.join(path.dirname(reminder), 'DotTask.lnk'), path.join(app.getPath('desktop'), 'DotTask.lnk')];
  for (const file of files) {
    try {
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      const link = shell.readShortcutLink(file);
      if (file === reminder ? !isOwned(link) : link.appUserModelId !== appId) continue;
      if (link.target.toLowerCase() !== programPath().toLowerCase() || matchesIcon(link)) continue;
      if (!shell.writeShortcutLink(file, 'update', {target: link.target, icon: shortcutIcon(), iconIndex: 0}))
        console.warn('DotTask 快捷方式图标更新失败');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('无法检查 DotTask 快捷方式图标');
    }
  }
}

export function taskNotificationStatus(): WindowsTaskNotificationStatus {
  if (!available()) return 'unsupported';
  try {
    const link = shell.readShortcutLink(shortcutPath());
    if (isOwned(link) && link.target.toLowerCase() === programPath().toLowerCase()) return 'ready';
  } catch {
    // 还没有建立有效的开始菜单快捷方式。
  }
  return 'needsShortcut';
}

export async function configureTaskNotificationShortcut(): Promise<WindowsTaskNotificationStatus> {
  if (!available()) return 'unsupported';
  const file = shortcutPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const existing = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing && (!existing.isFile() || existing.isSymbolicLink() || !isOwned(shell.readShortcutLink(file)))) {
    throw new Error('开始菜单中已有同名项，未覆盖。');
  }
  if (existing && taskNotificationStatus() === 'ready' && matchesIcon(shell.readShortcutLink(file))) return 'ready';
  const target = programPath();
  if (!shell.writeShortcutLink(file, existing ? 'replace' : 'create', {
    target, icon: shortcutIcon(), iconIndex: 0, cwd: path.dirname(target), description: 'DotTask 任务到期提醒', appUserModelId: appId, toastActivatorClsid: activator,
  })) {
    throw new Error('无法在开始菜单写入通知快捷方式。');
  }
  return taskNotificationStatus();
}

function send(kind: 'test' | 'reminder', body: string, onClick: () => void) {
  if (taskNotificationStatus() !== 'ready') throw new Error('请先创建或更新 Windows 通知快捷方式。');
  active.get(kind)?.close();
  const toast = new Notification({ title: kind === 'test' ? 'DotTask 测试通知' : 'DotTask 任务到期提醒', body });
  active.set(kind, toast);
  toast.once('click', onClick);
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      toast.close();
      reject(new Error('Windows 没有确认显示通知，请检查系统通知设置。'));
    }, 8000);
    toast.once('show', () => { clearTimeout(timer); resolve(); });
    toast.once('failed', () => {
      clearTimeout(timer);
      reject(new Error('Windows 无法显示通知，请检查系统通知设置。'));
    });
    try {
      toast.show();
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

export async function sendTestTaskNotification(onClick: () => void) {
  await send('test', '点击通知可回到 DotTask 任务中心。', onClick);
}

export async function sendTaskDeadlineNotification(counts: TaskDeadlineCounts, onClick: () => void) {
  await send('reminder', `今天到期 ${counts.dueToday} 项，已逾期 ${counts.overdue} 项。`, onClick);
}
