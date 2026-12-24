export type GraphData = {
  notes: Array<{ path: string; title: string;tags?:string[] }>;
  links: Array<{ from: string; to: string }>;
};

export type CanvasColor = string;
export type CanvasSide = 'top' | 'bottom' | 'right' | 'left';
export type CanvasNode = {
  id: string; type: string; x: number; y: number; width: number; height: number;
  color?: CanvasColor;
  text?: string; file?: string; subpath?: string; url?: string;
  label?: string; background?: string; backgroundStyle?: 'cover' | 'ratio' | 'repeat';
  [key: string]: unknown;
};
export type CanvasEdge = {
  id: string; fromNode: string; toNode: string;
  fromSide?: CanvasSide; toSide?: CanvasSide;
  fromEnd?: 'none' | 'arrow'; toEnd?: 'none' | 'arrow';
  color?: CanvasColor; label?: string;
  [key: string]: unknown;
};
export type CanvasData = { nodes: CanvasNode[]; edges: CanvasEdge[]; [key: string]: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isCanvasColor(value: unknown): value is CanvasColor {
  return typeof value === 'string' && (/^#[\da-f]{6}$/iu.test(value) || /^[1-6]$/u.test(value));
}

export function parseCanvas(source: string): CanvasData {
  const value: unknown = JSON.parse(source.replace(/^\uFEFF/u, ''));
  if (!isRecord(value) || (value.nodes !== undefined && !Array.isArray(value.nodes)) ||
      (value.edges !== undefined && !Array.isArray(value.edges))) throw new Error('无法读取此白板。');
  const rawNodes: unknown[] = value.nodes === undefined ? [] : value.nodes as unknown[];
  const rawEdges: unknown[] = value.edges === undefined ? [] : value.edges as unknown[];
  const sides: CanvasSide[] = ['top', 'bottom', 'right', 'left'];
  if (rawNodes.length > 500 || rawEdges.length > 2000) throw new Error('无法读取此白板。');
  const ids = new Set<string>();
  for (const value of rawNodes) {
    if (!isRecord(value)) throw new Error('此白板包含当前版本无法读取的卡片。');
    const node = value;
    const { x, y, width, height } = node;
    if (typeof node.id !== 'string' || !node.id || ids.has(node.id) || typeof node.type !== 'string' || !node.type ||
        typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number' || typeof height !== 'number' ||
        ![x, y, width, height].every(Number.isSafeInteger) || width <= 0 || height <= 0 ||
        (node.color !== undefined && !isCanvasColor(node.color))) {
      throw new Error('此白板包含无效的卡片属性。');
    }
    if ((node.type === 'text' && typeof node.text !== 'string') ||
        (node.type === 'file' && (typeof node.file !== 'string' ||
          (node.subpath !== undefined && typeof node.subpath !== 'string'))) ||
        (node.type === 'link' && typeof node.url !== 'string') ||
        (node.type === 'group' && ((node.label !== undefined && typeof node.label !== 'string') ||
          (node.background !== undefined && typeof node.background !== 'string') ||
          (node.backgroundStyle !== undefined && !['cover', 'ratio', 'repeat'].includes(String(node.backgroundStyle)))))) {
      throw new Error('此白板包含无效的卡片内容。');
    }
    ids.add(node.id);
  }
  const edgeIds = new Set<string>();
  for (const value of rawEdges) {
    if (!isRecord(value)) throw new Error('此白板包含无效的连线。');
    const edge = value;
    if (typeof edge.id !== 'string' || !edge.id || edgeIds.has(edge.id) ||
        typeof edge.fromNode !== 'string' || !ids.has(edge.fromNode) ||
        typeof edge.toNode !== 'string' || !ids.has(edge.toNode) ||
        (edge.fromSide !== undefined && !sides.includes(edge.fromSide as CanvasSide)) ||
        (edge.toSide !== undefined && !sides.includes(edge.toSide as CanvasSide)) ||
        (edge.fromEnd !== undefined && !['none', 'arrow'].includes(String(edge.fromEnd))) ||
        (edge.toEnd !== undefined && !['none', 'arrow'].includes(String(edge.toEnd))) ||
        (edge.color !== undefined && !isCanvasColor(edge.color)) ||
        (edge.label !== undefined && typeof edge.label !== 'string')) throw new Error('此白板包含无效的连线。');
    edgeIds.add(edge.id);
  }
  // 保留顶层及节点/连线上的未知字段。该版本不认识的节点也会留在数据中，供原样保存。
  return { ...value, nodes: rawNodes as CanvasNode[], edges: rawEdges as CanvasEdge[] };
}

export type GitChange = { path: string; staged: string; worktree: string; previousPath?: string };
export type GitConflictKind = 'content' | 'rename-rename' | 'rename-delete' | 'rename-modify' | 'modify-delete' | 'add-add' | 'ambiguous';
export type GitConflictSummary = {
  path: string; paths: string[]; basePath: string | null; oursPath: string | null; theirsPath: string | null;
  kind: GitConflictKind; resolvable: boolean;
};
export type GitState = {
  syncMessage?:string; installed: boolean; repository: boolean; branch: string; upstream: string;
  changes: GitChange[]; conflicts: string[]; conflictGroups: GitConflictSummary[]; ahead: number; behind: number; remote: boolean;
};
export type GitConflictVersions = GitConflictSummary & {
  binary?:boolean; fingerprint: string; base: string | null; ours: string | null; theirs: string | null;
};
export type GitConflict = GitConflictVersions & { current: Record<string, import('./contracts.ts').Note | null> };
export type GitConflictResolution = {
  bothPath?:string; confirmDelete?:boolean; path: string; fingerprint: string; targetPath: string | null; revisions: Record<string, string | null>; text: string | null;
};
export type GitAction = 'connect' | 'initialize' | 'stage' | 'unstage' | 'commit' | 'pull' | 'push' | 'sync';

export const editorModes = ['即时预览', '源码', '分栏', '阅读'] as const;
export type EditorMode = typeof editorModes[number];

export type WorkTab = (
  | { id: string; kind: 'home' }
  | { id: string; kind: 'graph'; focus: string | null }
  | { id: string; kind: 'tasks' }
  | { id: string; kind: 'properties' }
  | { id: string; kind: 'broken-links' }
  | { id: string; kind: 'attachment'; path:string }
  | { id: string; kind: 'pdf'; path:string }
  | { id:'assets'|'review'|'share';kind:'assets'|'review'|'share' }
  | { id: string; kind: 'base'; path: string }
  | { id: string; kind: 'document'; path: string }) & { pinned?: boolean };

export type WorkspaceSession = {
  railCollapsed: boolean;
  taskSidebar: boolean;
  lastNoteTab: string | null;
  taskView: import('./task-view.ts').TaskView;
  tabs: WorkTab[];
  active: string;
  mode: EditorMode;
  panels: { left: boolean; right: boolean };
  favorites: string[];
  recent: string[];
};

export type GitHistoryEntry = { commit: string; date: string; subject: string; path: string };
export type GitHistory = { entries: GitHistoryEntry[]; truncated: boolean };
export type GitHistoryVersion = { entry: GitHistoryEntry; text: string; current: import('./contracts.ts').Note };

