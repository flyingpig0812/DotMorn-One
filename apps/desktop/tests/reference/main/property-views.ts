import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { PropertyViewSettings, PropertyViewState, SavedPropertyView } from '../../../src/shared/property-views.ts';

const maxViews = 50;
const maxFileSize = 1024 * 1024;
const badSettings = '自定义视图设置无效。';
const badFile = '自定义视图配置无法读取，现有文件已保留。';
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;

function requireOutsideVault(root: string, target: string) {
  const relative = path.relative(root, target);
  if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)) {
    throw new Error('自定义视图配置需要存放在笔记库之外。');
  }
}

function viewFile(userData: string, root: string) {
  const key = createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex');
  const file = path.join(userData, 'workspace-property-views', key + '.json');
  requireOutsideVault(root, file);
  return file;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(badSettings);
  return value as Record<string, unknown>;
}

function fieldName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\x00-\x1f\x7f]/u.test(value);
}

function settingsFrom(value: unknown): PropertyViewSettings {
  const { query, field, columns, sortField, descending } = object(value);
  if (typeof query !== 'string' || query.length > 256 || /[\x00-\x1f\x7f]/u.test(query) ||
      (field !== '' && !fieldName(field)) || (sortField !== null && !fieldName(sortField)) || typeof descending !== 'boolean' ||
      (columns !== null && (!Array.isArray(columns) || columns.length > 200 || !columns.every(fieldName)))) throw new Error(badSettings);
  return { query, field, columns: columns === null ? null : [...new Set(columns)], sortField, descending };
}

function nameKey(name: string) {
  return name.normalize('NFKC').toLowerCase();
}

function viewName(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60 || /[\x00-\x1f\x7f]/u.test(value)) {
    throw new Error('请输入 1 到 60 个字符的视图名称。');
  }
  const name = value.trim();
  if (nameKey(name) === '默认视图') throw new Error('请为自定义视图使用其他名称。');
  return name;
}

async function loadFile(file: string): Promise<PropertyViewState> {
  try {
    if ((await fs.stat(file)).size > maxFileSize) throw new Error(badFile);
    const record = object(JSON.parse(await fs.readFile(file, 'utf8')));
    if (record.version !== 1 || !Array.isArray(record.views) || record.views.length > maxViews) throw new Error(badFile);
    const views: SavedPropertyView[] = record.views.map((value) => {
      const item = object(value);
      if (typeof item.id !== 'string' || !idPattern.test(item.id)) throw new Error(badFile);
      return { id: item.id, name: viewName(item.name), settings: settingsFrom(item.settings) };
    });
    if (new Set(views.map(({ id }) => id)).size !== views.length ||
        new Set(views.map(({ name }) => nameKey(name))).size !== views.length) throw new Error(badFile);
    const active = views.find(({ id }) => id === record.activeId);
    return { activeId: active?.id ?? null, views };
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return { activeId: null, views: [] };
    throw new Error(badFile);
  }
}

export function loadPropertyViews(userData: string, root: string) {
  return loadFile(viewFile(userData, root));
}

function applyAction(state: PropertyViewState, value: unknown): PropertyViewState {
  const action = object(value);
  if (action.kind === 'select' && action.id === null) return { ...state, activeId: null };
  const existing = state.views.find(({ id }) => id === action.id);
  if (action.kind === 'create' || action.kind === 'rename') {
    const name = viewName(action.name);
    const renamedId = action.kind === 'rename' ? existing?.id : undefined;
    if (state.views.some((item) => item.id !== renamedId && nameKey(item.name) === nameKey(name))) {
      throw new Error('已存在同名视图。');
    }
    if (action.kind === 'create') {
      if (state.views.length === maxViews) throw new Error('此笔记库最多可保存 50 个自定义视图。');
      const item = { id: randomUUID(), name, settings: settingsFrom(action.settings) };
      return { activeId: item.id, views: [...state.views, item] };
    }
    if (existing) return { ...state, views: state.views.map((item) => item.id === existing.id ? { ...item, name } : item) };
  }
  if (!existing) throw new Error('自定义视图已不存在，请重新打开属性表。');
  if (action.kind === 'select') return { ...state, activeId: existing.id };
  if (action.kind === 'update') {
    const settings = settingsFrom(action.settings);
    return { ...state, views: state.views.map((item) => item.id === existing.id ? { ...item, settings } : item) };
  }
  if (action.kind === 'delete') {
    return { activeId: state.activeId === existing.id ? null : state.activeId, views: state.views.filter((item) => item.id !== existing.id) };
  }
  throw new Error(badSettings);
}

export async function changePropertyViews(userData: string, root: string, action: unknown) {
  const file = viewFile(userData, root);
  const next = applyAction(await loadFile(file), action);
  const text = JSON.stringify({ version: 1, ...next });
  if (Buffer.byteLength(text) > maxFileSize) throw new Error('自定义视图配置太大，未保存。');
  const parent = path.dirname(file);
  await fs.mkdir(parent, { recursive: true });
  requireOutsideVault(root, await fs.realpath(parent));
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, text, { flag: 'wx' });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }
  return next;
}
