import {group as assetGroup} from '../../../src/shared/attachment-formats.ts';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Entry } from '../../../src/shared/contracts.ts';
import { editorModes, type WorkTab, type WorkspaceSession } from '../../../src/shared/workbench.ts';
import { validateSegment } from './vault.ts';
import { isInboxPath } from '../../../src/shared/contracts.ts';
import { inboxSource, inboxView, taskFilters, taskView, type TaskView } from '../../../src/shared/task-view.ts';

const maxBytes = 512 * 1024;
const maxFavorites = 100;
const maxRecent = 20;

function sessionFile(userData: string, root: string) {
  const key = createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex');
  return path.join(userData, 'workspace-sessions', key + '.json');
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

function documentPath(value: unknown, available?: Set<string>, pattern = /\.(md|canvas)$/iu) {
  if (typeof value !== 'string' || !pattern.test(value) || (available && !available.has(value))) return null;
  try {
    value.split('/').forEach(validateSegment);
    return value;
  } catch {
    return null;
  }
}

function tabFrom(value: unknown, available?: Set<string>): WorkTab | null {
  const tab = object(value);
  const id = typeof tab.id === 'string' && /^tab:[a-f0-9-]{36}$/.test(tab.id) ? tab.id : null;
  const pin = tab.pinned === true ? {pinned: true} : {};
  switch (tab.kind) {
    case 'home':
      return typeof tab.id === 'string' && /^home:\d{1,12}$/.test(tab.id) ? { id: tab.id, kind: 'home' } : null;
    case 'tasks':
      return { id: 'tasks', kind: 'tasks' };
    case 'properties':
      return { id: 'properties', kind: 'properties' };
    case 'broken-links':
      return { id: 'broken-links', kind: 'broken-links' };
    case 'graph': {
      const focus = documentPath(tab.focus, available);
      return { id: 'graph', kind: 'graph', focus: focus && /\.md$/i.test(focus) ? focus : null };
    }
    case 'document': {
      const relative = documentPath(tab.path, available);
      return relative ? { ...pin, id: id ?? 'file:' + relative, kind: 'document', path: relative } : null;
    }
    case 'assets': case 'review': case 'share':return {id:tab.kind,kind:tab.kind};
    case 'attachment': {
      const relative=documentPath(tab.path,available,/\.[a-z0-9]+$/i);
      return relative&&assetGroup(relative)?{...pin,id:id??'attachment:'+relative,kind:'attachment',path:relative}:null;
    }
    case 'pdf': {
      const relative=documentPath(tab.path,available,/\.pdf$/iu);
      return relative?{...pin,id:id??'pdf:'+relative,kind:'pdf',path:relative}:null;
    }
    case 'base': {
      const relative = documentPath(tab.path, available, /\.base$/iu);
      return relative ? { ...pin, id: id ?? 'base:' + relative, kind: 'base', path: relative } : null;
    }
    default:
      return null;
  }
}

function documentPaths(entries: Entry[], result = new Set<string>()) {
  for (const entry of entries) {
    if (entry.children) documentPaths(entry.children, result);
    else if (!entry.managed && (/\.(md|canvas|base|pdf)$/i.test(entry.path)||assetGroup(entry.path))) result.add(entry.path);
  }
  return result;
}

function shortcutPaths(value: unknown, available: Set<string> | undefined, limit: number) {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(value) ? value : []) {
    const relative = documentPath(item, available);
    if (!relative || seen.has(relative)) continue;
    seen.add(relative);
    result.push(relative);
    if (result.length >= limit) break;
  }
  return result;
}

function readTaskView(value: unknown): TaskView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return inboxView();
  const view = object(value);
  const filter = taskFilters.find((item) => item === view.filter);
  if (!filter || typeof view.source !== 'string') return inboxView();
  const source = view.source === '' || view.source === 'notes' || view.source === inboxSource ? view.source : documentPath(view.source, undefined, /\.md$/iu);
  if (source === null) return inboxView();
  const priority = view.priority;
  return taskView({
    filter, source,
    priority: priority === 'high' || priority === 'medium' || priority === 'low' || priority === 'unset' ? priority : '',
    project: typeof view.project === 'string' ? view.project.slice(0, 80) : '',
    query: typeof view.query === 'string' ? view.query.slice(0, 256) : '',
  });
}

export function sanitize(value: unknown, available?: Set<string>): WorkspaceSession {
  const raw = object(value);
  const tabs: WorkTab[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw.tabs) ? raw.tabs : []) {
    const tab = tabFrom(item, available);
    if (tab && !seen.has(tab.id) && (!('path' in tab) || !tabs.some(t=>'path' in t && t.path===tab.path))) {
      seen.add(tab.id);
      tabs.push(tab);
    }
  }
  tabs.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned));
  if (!tabs.length) tabs.push({ id: 'home:0', kind: 'home' });
  const mode = editorModes.find((item) => item === raw.mode) ?? editorModes[0];
  const panels = object(raw.panels);
  return {
    tabs, active: tabs.find((tab) => tab.id === raw.active)?.id ?? tabs[0].id, mode,
    panels: { left: panels.left !== false, right: panels.right !== false },
    railCollapsed: raw.railCollapsed === true,
    taskSidebar: raw.taskSidebar !== false,
    lastNoteTab: tabs.find((tab) => tab.id === raw.lastNoteTab && tab.kind !== 'tasks')?.id ?? null,
    taskView: readTaskView(raw.taskView),
    favorites: shortcutPaths(raw.favorites, available, maxFavorites),
    recent: shortcutPaths(raw.recent, available, maxRecent),
  };
}

export async function loadSession(userData: string, root: string, entries?: Entry[]): Promise<WorkspaceSession | null> {
  try {
    const file = sessionFile(userData, root);
    if ((await fs.stat(file)).size > maxBytes) return null;
    const data = await fs.readFile(file);
    if (data.length > maxBytes) return null;
    const record = object(JSON.parse(data.toString('utf8')));
    if (record.version !== 1) return null;
    const session=sanitize(record, entries?documentPaths(entries):undefined);
    const source=session.taskView.source;
    if(entries&&isInboxPath(source)) {
      const old=entries.flatMap(e=>e.children??[]).find(e=>e.path.toLowerCase()===source.toLowerCase());
      if(!old || old.managed)session.taskView.source=inboxSource;
    }
    return session;
  } catch {
    return null;
  }
}

export async function saveSession(userData: string, root: string, session: unknown) {
  const file = sessionFile(userData, root);
  const relative = path.relative(root, file);
  if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)) {
    throw new Error('工作区布局需要保存在笔记库之外。');
  }
  const text = JSON.stringify({ version: 1, ...sanitize(session) });
  if (Buffer.byteLength(text) > maxBytes) throw new Error('工作区标签过多，无法记录布局。');
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, text, { flag: 'wx' });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }
}
