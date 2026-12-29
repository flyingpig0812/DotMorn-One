export type FileType = 'md' | 'canvas' | 'base';
export type AssociationAction = 'status' | 'settings' | 'register' | 'repair' | 'unregister' | 'default';
export type AssociationEntry = {
  ext: FileType;
  state: 'registered' | 'missing' | 'broken' | 'other' | 'unsupported';
  isDefault: boolean;
  defaultApp: string | null;
  detected: boolean;
};
export type AssociationStatus = {
  system: 'windows' | 'linux';
  edition: 'setup' | 'zip' | 'portable' | 'appimage' | 'deb' | 'dev' | 'unknown';
  entries: AssociationEntry[];
  canRegister: boolean;
  canRemove: boolean;
  message: string;
};
export const typeNames = { md: 'Markdown 笔记', canvas: '白板', base: '数据库视图' };
export const editionNames = {
  setup: '安装版',
  zip: 'ZIP 解压版',
  portable: '单文件版',
  appimage: 'AppImage',
  deb: 'Linux 系统版',
  dev: '隔离环境',
  unknown: '桌面版',
};

export function registration(status: AssociationStatus) {
  const has = (state: AssociationEntry['state']) => status.entries.some((entry) => entry.state === state);
  if (has('other')) return '其他安装实例';
  if (has('unsupported')) return '暂不支持';
  if (has('broken')) return '需要修复';
  if (has('missing')) return has('registered') ? '部分已注册' : '未注册';
  return '已注册';
}
export function associationLabel(item: AssociationEntry) {
  if (item.state === 'other') return '其他实例已注册';
  if (item.state === 'broken') return '关联异常';
  if (item.state === 'unsupported') return '暂不支持';
  if (item.state === 'missing') return '未注册';
  if (!item.detected) return '检测失败';
  return item.isDefault ? '已设为默认' : '已注册';
}
