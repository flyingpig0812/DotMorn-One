export const grants = {
  notes: '读取笔记与链接',
  create: '新建笔记',
  append: '追加笔记',
  edit: '覆盖笔记正文',
  move: '重命名与移动',
  trash: '移入回收站',
  folders: '创建文件夹',
  tasks: '查询任务和项目',
  add: '创建任务和项目',
  modify: '编辑任务',
  complete: '切换完成状态',
  remove: '删除独立任务',
};
export type Grant = keyof typeof grants;
export const presets: Record<string, Grant[]> = {
  read: ['notes', 'tasks'],
  assistant: ['notes', 'tasks', 'create', 'append', 'folders', 'add', 'modify', 'complete'],
};
export type Policy = { enabled: boolean; root: string; allow: string[]; deny: string[]; rights: Grant[] };
export const initial: Policy = { enabled: false, root: '', allow: [], deny: [], rights: presets.read };
export const clients = ['Codex', 'Claude Code', 'Cursor', 'VS Code', 'Claude Desktop', 'Gemini CLI', 'Qoder CN', 'Qoder CN IDE'] as const;
export type Client = (typeof clients)[number];
export type Action = 'install' | 'remove' | 'restore';
export type Request =
  | { op: 'status' | 'detect' | 'test' | 'projects' }
  | { op: 'save'; policy: Policy }
  | { op: 'folder'; client: Client }
  | { op: 'preview' | 'apply'; action: Action; names: Client[]; tokens?: string[] };
export type Log = { time: string; client: string; tool: string; result: string; ms: number; target?: string };
export type Report = {
  name: Client;
  file: string;
  snippet: string;
  status: string;
  backup: boolean;
  token?: string;
};
export type ToolDetection = { name: string; evidence: 'application' | 'profile' | 'none' };
export type State = {
  otherTools?: ToolDetection[];
  policy: Policy;
  reports?: Report[];
  sessions?: string[];
  logs?: Log[];
  message?: string;
  projects?: string[];
  ready?: boolean;
  toolCount?: number;
};
