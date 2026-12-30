// The IDs, not translated labels, are stored in device and exported preferences.
export const railNames = {
  newNote: '新建笔记',
  daily: '今日笔记',
  graph: '关系图谱',
  canvas: '白板',
  bases: '数据库',
  properties: '笔记属性',
  attachments: '附件管理',
  transfer: '导入与导出',
  maintenance: '知识库整理',
  brokenLinks: '断链检查',
} as const;

export type RailId = keyof typeof railNames;
export const railIds = Object.keys(railNames) as RailId[];
export const defaultPins: readonly RailId[] = ['newNote', 'daily', 'graph', 'attachments'];

export function railIdsFrom(value: unknown): RailId[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<RailId>();
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const id = entry === '今天的日记' ? 'daily' : railIds.find(k => k === entry || railNames[k] === entry);
    if (id) ids.add(id);
  }
  return [...ids];
}

// Older profiles only recorded hidden items. An explicit empty pin list is a valid layout.
export function readPins(value: unknown, hidden: string[]): RailId[] {
  const pins = railIdsFrom(value);
  const ordered = pins.length || (Array.isArray(value) && !value.length) ? pins : defaultPins;
  return ordered.filter(id => !hidden.includes(id));
}

export function togglePin(pins: RailId[], id: RailId): RailId[] {
  return pins.includes(id) ? pins.filter(item => item !== id) : [...pins, id];
}

// Pointer drops and the accessible up/down commands use the same final index.
export function movePin(pins: RailId[], id: RailId, index: number): RailId[] {
  const from = pins.indexOf(id);
  if (from < 0 || from === index || !Number.isInteger(index) || index < 0 || index >= pins.length) return pins;
  const next = pins.slice();
  next.splice(from, 1);
  next.splice(index, 0, id);
  return next;
}
