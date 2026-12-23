import type { WorkTab } from './workbench.ts';

export type Closed = { path: string; index: number; group?: string; side?: 'window' | 'right' | 'bottom' };
export type TabHistory = {
  read: () => Closed[];
  reopen: (items?: Closed[]) => void;
  shortcut: string;
};
export const closedLimit = 20;

// 记录按关闭时间倒序保存。只过滤显示和重开的候选项，保留原始记录供文件恢复后使用。
export function validClosed(stack: Closed[], available: Set<string>) {
  return stack.slice(0, closedLimit).filter(t => t && typeof t.path === 'string' && available.has(t.path)
    && Number.isInteger(t.index) && t.index >= 0 && (!t.side || ['right', 'bottom', 'window'].includes(t.side)));
}

export function recentTabs(stack: Closed[]) {
  const seen = new Set<string>();
  const rows: Closed[] = [];
  const groups = new Map<string, Closed[]>();
  for (const item of stack) {
    if (item.group) {
      const group = groups.get(item.group) ?? [];
      if (!group.some(t => t.path === item.path)) group.push(item);
      groups.set(item.group, group);
    }
    if (!seen.has(item.path) && rows.length < 10) {
      rows.push(item);
      seen.add(item.path);
    }
  }
  // 单项列表限制为十条，批量重开仍恢复该批所有有效文件，按原标签位置插入。
  const batch = [...groups.values()].find(group => group.length > 1) ?? [];
  return { rows, batch: batch.sort((a, b) => a.index - b.index) };
}

export const defaultRestore = { tabs: true, layout: true };
export function restorePreferences(value: Partial<typeof defaultRestore>) {
  return { tabs: value.tabs !== false, layout: value.layout !== false };
}

export type SideWidths = { left?: number; right?: number };
export function sideWidths(value?: SideWidths): SideWidths {
  const result: SideWidths = {};
  for (const side of ['left', 'right'] as const) {
    const width = value?.[side];
    if (typeof width === 'number' && Number.isFinite(width))
      result[side] = Math.max(184, Math.min(420, Math.round(width)));
  }
  return result;
}

// 记住标签但不恢复分屏时，把原先分散在不同编辑组的笔记放回主标签栏。
export function mergePaneTabs(main: WorkTab[], groups: { paths: string[]; pins?: string[] }[], files: Set<string>) {
  const tabs = [...main];
  const paths = new Set(main.flatMap(t => 'path' in t ? [t.path] : []));
  for (const group of groups) {
    if (!Array.isArray(group?.paths)) continue;
    for (const path of group.paths) {
      if (paths.has(path) || !files.has(path) || !/\.(md|canvas|base)$/i.test(path)) continue;
      paths.add(path);
      tabs.push({ id: 'tab:' + crypto.randomUUID(), kind: /\.base$/i.test(path) ? 'base' : 'document',
        path, pinned: Array.isArray(group.pins) && group.pins.includes(path) });
    }
  }
  return tabs.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
}
