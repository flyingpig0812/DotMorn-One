import { extension, group, labels } from './attachment-formats.ts';
import type { Entry } from './contracts.ts';

export const treeTypeLabels = {
  image: labels.image, document: labels.document, sheet: labels.sheet,
  audio: labels.audio, video: labels.video, archive: labels.archive,
  code: '代码与脚本', text: '文本与配置', canvas: '白板', base: '数据库', other: labels.other,
};
export type TreeType = keyof typeof treeTypeLabels;
export const treeTypes = Object.keys(treeTypeLabels) as TreeType[];
export type TreeFilter = { enabled: boolean; types: TreeType[] };
export const defaultTreeFilter: TreeFilter = { enabled: false, types: treeTypes };

const textExtensions = new Set('txt log text json jsonl xml yaml yml toml ini conf properties'.split(' '));
export function treeType(path: string): TreeType | 'md' {
  const ext = extension(path);
  if (ext === 'md' || ext === 'canvas' || ext === 'base') return ext;
  if (textExtensions.has(ext)) return 'text';
  return group(path) ?? 'other';
}

export function normalizeTreeFilter(value: TreeFilter): TreeFilter {
  if (!Array.isArray(value.types)) return defaultTreeFilter;
  const types = treeTypes.filter(type => value.types.includes(type));
  return { enabled: value.enabled === true && types.length > 0, types };
}

export function changeTreeFilter(current: TreeFilter, action: TreeType | 'toggle' | 'all' | 'clear'): TreeFilter {
  if (action === 'toggle') return { enabled: !current.enabled, types: current.types.length ? current.types : treeTypes };
  if (action === 'all') return { enabled: true, types: treeTypes };
  if (action === 'clear') return { enabled: false, types: [] };
  const selected = new Set(current.types);
  if (selected.has(action)) selected.delete(action);
  else selected.add(action);
  return { enabled: selected.size > 0, types: treeTypes.filter(type => selected.has(type)) };
}

// Only filter rows in the file browser. Keep the original paths for opening tabs and checking move conflicts.
export function filterTreeAttachments(entries: Entry[], filter: TreeFilter): Entry[] {
  if (filter.enabled && filter.types.length === treeTypes.length) return entries;
  const allowed = new Set(filter.enabled ? filter.types : []);
  function visit(list: Entry[]): Entry[] {
    const result: Entry[] = [];
    for (const entry of list) {
      if (entry.children) {
        result.push({ ...entry, children: visit(entry.children) });
      } else {
        const kind = treeType(entry.path);
        if (kind === 'md' || allowed.has(kind)) result.push(entry);
      }
    }
    return result;
  }
  return visit(entries);
}
