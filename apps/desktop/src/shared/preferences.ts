import { isTheme, type Theme } from './theme.ts';
export const commands = [
  ['find', '文内查找', 'editor', 'Ctrl+F'],
  ['replace', '文内替换', 'editor', 'Ctrl+H'],
  ['line', '跳转行号', 'editor', 'Ctrl+Alt+G'],
  ['nextHit', '下一个匹配', 'editor', 'Ctrl+G'],
  ['focus', '专注写作', 'editor', 'Ctrl+Shift+F'],
  ['n', '新建笔记', 'note', 'Ctrl+N'],
  ['task', '新建任务', 'task', 'Ctrl+N'],
  ['s', '保存当前文档', 'note', 'Ctrl+S'],
  ['o', '打开文件', 'global', 'Ctrl+O'],
  ['p', '搜索', 'global', 'Ctrl+P'],
  ['t', '新标签页', 'note', 'Ctrl+T'],
  ['reopen', '恢复标签', 'note', 'Ctrl+Shift+T'],
  ['w', '关闭标签', 'global', 'Ctrl+W'],
  [',', '设置', 'global', 'Ctrl+,'],
] as const;
export const scopeNames: Record<string, string> = {global:'全局',task:'任务',note:'笔记',editor:'编辑器'};
export const toolNames: Record<string, string> = {
  "undo": "撤销",
  "redo": "重做",
  "h2": "二级标题",
  "h3": "三级标题",
  "bold": "加粗",
  "italic": "斜体",
  "strike": "删除线",
  "inlineCode": "行内代码",
  "quote": "引用",
  "bullet": "无序列表",
  "ordered": "有序列表",
  "task": "任务框",
  "link": "插入链接",
  "code": "插入代码块",
  "table": "插入表格",
  "rule": "插入分隔线"
};
export const railNames: Record<string, string> = {
  "newNote": "新建笔记",
  "daily": "今日笔记",
  "graph": "关系图谱",
  "canvas": "白板",
  "bases": "数据库",
  "properties": "笔记属性",
  "attachments": "附件管理",
  "transfer": "导入与导出",
  "maintenance": "知识库整理",
  "brokenLinks": "断链检查"
};
export const controls = Object.keys(toolNames);
export const optionalRail = Object.keys(railNames);
export const dailyNoteLabel = railNames.daily;
// Only decode known legacy labels. Future translations never become user preference keys.
export function actionId(names: Record<string, string>, name: string) {
  return Object.hasOwn(names, name) ? name : Object.keys(names).find(k => names[k] === name) ?? '';
}
export type LayoutPrefs = {
  system: boolean;
  width: '固定' | '舒适' | '全宽';
  dense: boolean;
  tools: string[];
  omit: string[];
  rail: string[];
};
export const initialLayout: LayoutPrefs = {
  system: false,
  width: '全宽',
  dense: false,
  tools: controls,
  omit: [],
  rail: [],
};
export const reserved =
  /^(?:Alt\+(?:F4|TAB|ARROWLEFT|ARROWRIGHT)|Ctrl\+(?:ALT\+DELETE|TAB|SHIFT\+TAB|[ACVXYZ]))$/i;
export const currentTheme = (system: boolean, manual: Theme, light: boolean): Theme =>
  system ? (light ? 'light' : 'dark') : manual;
export function conflict(id: string, key: string, keys: Record<string, string>) {
  const item = commands.find(([i]) => i === id);
  if (!key || !item) return '';
  if (
    reserved.test(key) ||
    !/^(?:Ctrl\+(?:Alt\+)?|Alt\+)(?:Shift\+)?(?:[A-Z0-9,.;/\[\]\\\-=`]|F\d\d?|ARROW(?:UP|DOWN|LEFT|RIGHT)|ENTER|HOME|END)$/.test(
      key,
    )
  )
    return '该按键属于系统或编辑保留组合，或暂不支持';
  const scope = item[2];
  const other = commands.find(
    ([i, , area]) =>
      i !== id &&
      keys[i] === key &&
      (area === scope || area === 'global' || scope === 'global' || (area !== 'task' && scope !== 'task')),
  );
  return other ? key + ' 已用于“' + other[1] + '”，与“' + item[1] + '”冲突' : '';
}
export function cleanLayout(d: Partial<LayoutPrefs>): LayoutPrefs {
  const valid = (v: unknown, names: Record<string,string>) =>
    Array.isArray(v) ? Array.from(new Set(v.map(s => actionId(names, s)).filter(Boolean))) : [];
  const list = valid(d?.tools, toolNames);
  // 旧版本以显示名称保存隐藏的导航项。读取本机偏好和导入文件时统一旧名称。
  const rail = Array.isArray(d?.rail)
    ? d.rail.map((name) => name === '今天的日记' ? dailyNoteLabel : name)
    : [];
  return {
    dense: d?.dense === true,
    system: d?.system === true,
    width: d?.width === '固定' || d?.width === '舒适' || d?.width === '全宽' ? d.width : initialLayout.width,
    tools: [...list, ...controls.filter((n) => !list.includes(n))],
    omit: valid(d?.omit, toolNames),
    rail: valid(rail, railNames),
  };
}
export function preferenceFile(data: unknown) {
  const source = data as {
    version?: number;
    theme?: Theme;
    layout?: LayoutPrefs;
    keys?: Record<string, string>;
  };
  if (
    source?.version !== 1 ||
    !source.layout ||
    !source.keys ||
    !isTheme(source.theme)
  )
    throw Error('未知版本或不完整的偏好文件');
  const keys: Record<string, string> = {};
  for (const [id, , , fallback] of commands) {
    const key = source.keys[id] ?? fallback;
    if (typeof key !== 'string') throw Error('无效的按键');
    const error = conflict(id, key, keys);
    if (error) throw Error(error);
    keys[id] = key;
  }
  return { version: 1, theme: source.theme, layout: cleanLayout(source.layout), keys };
}
