import { isTheme, type Theme } from './theme.ts';
export const commands = [
  ['find', '文内查找', '编辑器', 'Ctrl+F'],
  ['replace', '文内替换', '编辑器', 'Ctrl+H'],
  ['line', '跳转行号', '编辑器', 'Ctrl+Alt+G'],
  ['nextHit', '下一个匹配', '编辑器', 'Ctrl+G'],
  ['focus', '专注写作', '编辑器', 'Ctrl+Shift+F'],
  ['n', '新建笔记', '笔记', 'Ctrl+N'],
  ['task', '新建任务', '任务', 'Ctrl+N'],
  ['s', '保存当前文档', '笔记', 'Ctrl+S'],
  ['o', '打开文件', '全局', 'Ctrl+O'],
  ['p', '搜索', '全局', 'Ctrl+P'],
  ['t', '新标签页', '笔记', 'Ctrl+T'],
  ['reopen', '恢复标签', '笔记', 'Ctrl+Shift+T'],
  ['w', '关闭标签', '全局', 'Ctrl+W'],
  [',', '设置', '全局', 'Ctrl+,'],
] as const;
export const controls = [
  '撤销',
  '重做',
  '二级标题',
  '三级标题',
  '加粗',
  '斜体',
  '删除线',
  '行内代码',
  '引用',
  '无序列表',
  '有序列表',
  '任务框',
  '插入链接',
  '插入代码块',
  '插入表格',
  '插入分隔线',
];
export const dailyNoteLabel = '今日笔记';
export const optionalRail = [
  '新建笔记',
  dailyNoteLabel,
  '关系图谱',
  '白板',
  '数据库',
  '笔记属性',
  '附件管理',
  '导入与导出',
  '知识库整理',
  '断链检查',
];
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
      (area === scope || area === '全局' || scope === '全局' || (area !== '任务' && scope !== '任务')),
  );
  return other ? key + ' 已用于“' + other[1] + '”，与“' + item[1] + '”冲突' : '';
}
export function cleanLayout(d: Partial<LayoutPrefs>): LayoutPrefs {
  const valid = (v: unknown, names: string[]) =>
    Array.isArray(v) ? Array.from(new Set(v.filter((s) => names.includes(s)))) : [];
  const list = valid(d?.tools, controls);
  // 旧版本以显示名称保存隐藏的导航项。读取本机偏好和导入文件时统一旧名称。
  const rail = Array.isArray(d?.rail)
    ? d.rail.map((name) => name === '今天的日记' ? dailyNoteLabel : name)
    : [];
  return {
    dense: d?.dense === true,
    system: d?.system === true,
    width: d?.width === '固定' || d?.width === '舒适' || d?.width === '全宽' ? d.width : initialLayout.width,
    tools: [...list, ...controls.filter((n) => !list.includes(n))],
    omit: valid(d?.omit, controls),
    rail: valid(rail, optionalRail),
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
