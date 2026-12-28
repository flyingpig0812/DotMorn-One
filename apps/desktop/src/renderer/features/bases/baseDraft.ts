import type {
  BaseComparison,
  BaseCondition,
  BaseFilter,
  BaseSummaryKind,
  BaseViewFields,
} from '../../../shared/bases.ts';

export type ValueKind = 'string' | 'number' | 'boolean' | 'null';
export type Condition =
  | { folder: string }
  | { tag: string }
  | { link: string }
  | { property: string; operator: BaseComparison; kind: ValueKind; input: string };
export type FilterDraft = { mode: BaseFilter['mode']; conditions: Condition[] };
export type Draft = Omit<BaseViewFields, 'filters' | 'limit'> & {
  filters: FilterDraft;
  limit: string;
};
export const operators: [BaseComparison, string][] = [
  ['==', '等于'],
  ['!=', '不等于'],
  ['contains', '包含'],
  ['!contains', '不包含'],
  ['>', '大于'],
  ['>=', '大于等于'],
  ['<', '小于'],
  ['<=', '小于等于'],
];
export const summaryOptions: [BaseSummaryKind | '', string][] = [
  ['', '不汇总'],
  ['count', '计数'],
  ['sum', '求和'],
  ['avg', '平均值'],
  ['min', '最小值'],
  ['max', '最大值'],
];
export const fileLabels: Record<string, string> = {
  'file.name': '文件名',
  'file.basename': '名称',
  'file.path': '文件路径',
  'file.folder': '所属目录',
  'file.ext': '扩展名',
};
export const previewRows = 8;
export function filterDraftFor(filter: BaseFilter): FilterDraft {
  return {
    mode: filter.mode,
    conditions: filter.conditions.map((condition): Condition => {
      if ('folder' in condition || 'tag' in condition || 'link' in condition) return condition;
      const { property, operator, value } = condition;
      const kind = value === null ? 'null' : (typeof value as ValueKind);
      return { property, operator, kind, input: value === null ? '' : String(value) };
    }),
  };
}
export function draftFor(fields: BaseViewFields): Draft {
  return {
    ...fields,
    limit: fields.limit === null ? '' : String(fields.limit),
    filters: filterDraftFor(fields.filters),
  };
}
export function serializeFilters(filters: FilterDraft): BaseFilter {
  const conditions: BaseCondition[] = filters.conditions.map((condition) => {
    if ('folder' in condition) return { folder: condition.folder.trim() };
    if ('tag' in condition) return { tag: condition.tag.trim().replace(/^#/u, '') };
    if ('link' in condition) return { link: condition.link.trim() };
    const { input, kind, property, operator } = condition;
    let value: string | number | boolean | null = input;
    if (kind === 'number') {
      if (!input.trim() || !Number.isFinite(Number(input))) throw new Error('请输入有效的筛选数字。');
      value = Number(input);
    } else if (kind === 'null') value = null;
    else if (kind === 'boolean') value = input === 'true';
    return { property, operator, value };
  });
  return { mode: filters.mode, conditions };
}
export function move<T>(items: T[], position: number, direction: number) {
  const target = position + direction;
  if (target < 0 || target >= items.length) return items;
  const result = [...items];
  [result[position], result[target]] = [result[target], result[position]];
  return result;
}
export function same(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}
export type BaseViewEditorProps = {
  root: string;
  path: string;
  view: number | null;
  close: (reload?: boolean) => void;
  finish: (view: number) => void;
};
