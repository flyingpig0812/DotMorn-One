import {displayLocale} from '../i18n/format.ts';
/** 保留各视图历史采用的精度和单位，避免更改既有文案。 */
export function formatBytes(bytes: number, style: 'default' | 'backup' | 'draft' | 'update' = 'default') {
  const kb = bytes / 1024;
  const mb = kb / 1024;
  if (style === 'update') return mb >= 1 ? mb.toFixed(1) + ' MB' : Math.round(kb) + ' KB';
  if (style === 'backup') return mb > 1 ? mb.toFixed(2) + ' MiB' : Math.ceil(kb) + ' KiB';
  if (mb >= 1) return mb.toFixed(style === 'draft' ? 2 : 1) + ' MiB';
  if (kb >= 1) return (style === 'draft' ? kb.toFixed(1) : Math.ceil(kb)) + ' KiB';
  return bytes + ' B';
}

export const localDateTime = (timestamp: number, empty: string, options?: Intl.DateTimeFormatOptions) =>
  timestamp ? new Date(timestamp).toLocaleString(displayLocale(), options) : empty;

export const noteTitle = (path: string) =>
  path
    .split('/')
    .at(-1)!
    .replace(/\.(md|canvas)$/i, '');
export const isCanvas = (path: string) => /\.canvas$/i.test(path);
