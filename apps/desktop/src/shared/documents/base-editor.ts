
import { isAlias, isCollection, isMap, isNode, isScalar, isSeq, visit, type Node, type YAMLMap, type YAMLSeq } from 'yaml';
import {
  baseFileLimit,
  type BaseComparison,
  type BaseEditorState,
  type BaseFilter,
  type BaseGroupBy,
  type BaseSort,
  type BaseSummaryKind,
  type BaseViewAction,
  type BaseViewFields,
  type BaseViewPatch,
  type BaseViewType,
} from '../bases.ts';
import type { NoteProperty } from '../contracts.ts';
import { compileFormula } from './base-formulas.ts';
import {
  baseAliasKey,
  baseNoteField,
  basePropertyKeys,
  baseRecord,
  formulaNameFor,
  isIsoDate,
  normalizeSummaryKind,
  parseBaseCondition,
  parseBaseDocument,
  parseGroupBy,
  serializeBaseCondition,
} from './bases.ts';

const fieldKeys = ['name', 'type', 'order', 'filters', 'sort', 'groupBy', 'summaries', 'image', 'limit'] as const;
const comparisons: BaseComparison[] = ['==', '!=', '>', '>=', '<', '<=', 'contains', '!contains'];
const filterModes: BaseFilter['mode'][] = ['and', 'or', 'not'];
const defaultProperty = 'file.name';
const fileFields = new Set(basePropertyKeys());
const protectedText = '该字段含有注释、锚点或特殊 YAML 写法，请在原文件中编辑。';
const invalidChange = '数据库配置修改无效。';
const formulaIdentifier = /^[\p{L}_][\p{L}\p{N}_-]*$/u;

function text(value: unknown, limit = 120): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/u.test(value);
}

function propertyId(value: unknown, allowFormula = true): value is string {
  if (!text(value, 240) || /^this\./u.test(value)) return false;
  if (value.startsWith('formula.')) return allowFormula && formulaNameFor(value) !== null;
  return !value.startsWith('file.') || fileFields.has(value);
}

function parseSort(sort: unknown): BaseSort[] {
  if (sort === undefined) return [];
  if (!Array.isArray(sort) || sort.length > 20) throw new Error('当前排序需要在原文件中编辑。');
  return sort.map((item) => {
    const { property, direction, ...rest } = baseRecord(item, '排序项');
    if (!propertyId(property) || (direction !== 'ASC' && direction !== 'DESC') || Object.keys(rest).length) {
      throw new Error('当前排序需要在原文件中编辑。');
    }
    return { property, direction };
  });
}

function parseFilter(filters: unknown): BaseFilter {
  if (filters === undefined) return { mode: 'and', conditions: [] };
  if (typeof filters === 'string') return { mode: 'and', conditions: [parseBaseCondition(filters)] };
  const group = baseRecord(filters, '筛选条件');
  const [mode, ...rest] = Object.keys(group) as BaseFilter['mode'][];
  const entries = group[mode];
  if (rest.length || !filterModes.includes(mode) || !Array.isArray(entries) || entries.length > 20 ||
      !entries.every((entry) => typeof entry === 'string')) throw new Error('当前筛选需要在原文件中编辑。');
  return { mode, conditions: entries.map((entry) => parseBaseCondition(entry)) };
}

function serializeFilter(raw: unknown) {
  const { mode, conditions } = baseRecord(raw, '筛选设置');
  if (!filterModes.includes(mode as BaseFilter['mode']) || !Array.isArray(conditions) || conditions.length > 20) {
    throw new Error('筛选设置无效。');
  }
  const expressions = conditions.map((condition) => {
    const item = baseRecord(condition, '筛选项');
    let result: string;
    if (Object.hasOwn(item, 'folder')) {
      const { folder } = item;
      if (typeof folder !== 'string' || folder.length > 240 || /[\x00-\x1f\x7f]/u.test(folder)) throw new Error('目录无效。');
      result = serializeBaseCondition({ folder });
    } else if (Object.hasOwn(item, 'tag')) {
      const { tag } = item;
      if (!text(tag, 120)) throw new Error('标签无效。');
      result = serializeBaseCondition({ tag: tag.trim().replace(/^#/u, '') });
    } else if (Object.hasOwn(item, 'link')) {
      const { link } = item;
      if (!text(link, 240)) throw new Error('链接无效。');
      result = serializeBaseCondition({ link: link.trim() });
    } else {
      const { property, operator, value } = item;
      if (!propertyId(property) || !comparisons.includes(operator as BaseComparison) ||
          !(value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) ||
          (typeof value === 'string' && value.length <= 300 && !/[\x00-\x1f\x7f]/u.test(value)))) throw new Error('筛选项无效。');
      if (['>', '>=', '<', '<='].includes(operator as string) && typeof value !== 'number' && !isIsoDate(value)) {
        throw new Error('大小比较需要数字或 YYYY-MM-DD 日期值。');
      }
      result = serializeBaseCondition({ property, operator: operator as BaseComparison, value });
    }
    return result;
  });
  return { [expressions.length ? mode as string : 'and']: expressions };
}

function parseSummaries(raw: unknown): Record<string, BaseSummaryKind> {
  if (raw === undefined || raw === null) return {};
  const record = baseRecord(raw, '汇总配置');
  const output: Record<string, BaseSummaryKind> = {};
  for (const [key, val] of Object.entries(record)) {
    const kind = normalizeSummaryKind(val);
    if (!propertyId(key) || !kind) throw new Error('当前汇总配置需要在原文件中编辑。');
    output[key] = kind;
  }
  return output;
}

function parseFormulasRecord(raw: unknown): Record<string, string> {
  if (raw === undefined || raw === null) return {};
  const record = baseRecord(raw, '公式配置');
  const output: Record<string, string> = {};
  for (const [key, val] of Object.entries(record)) {
    if (!formulaIdentifier.test(key) || typeof val !== 'string') throw new Error('当前公式配置需要在原文件中编辑。');
    output[key] = val;
  }
  return output;
}

function readContext(source: string, index: number | null) {
  const { document, config, views } = parseBaseDocument(source);
  const root = document.contents;
  if (!isMap(root)) throw new Error('数据库配置的格式暂不支持编辑。');
  const sequence = root.get('views', true);
  if (!isSeq(sequence)) throw new Error('视图列表的格式暂不支持编辑。');
  if (index === null) {
    if (views.length >= 50) throw new Error('同一数据库最多保存 50 个视图。');
    return { config, views, root, sequence, map: null, view: {} as Record<string, unknown> };
  }
  const map = sequence.items[index];
  const viewType = views[index]?.type;
  if (!Number.isInteger(index) || !isMap(map) || (viewType !== 'table' && viewType !== 'cards')) {
    throw new Error('请选择有效的表格或卡片视图。');
  }
  return { config, views, root, sequence, map, view: views[index] };
}

function unsafe(node: unknown) {
  return isNode(node) && (isAlias(node) || !!node.tag || ('anchor' in node && !!node.anchor));
}

function canReplace(node: unknown) {
  if (!isNode(node) || !node.range || unsafe(node) || node.range[0] === node.range[1]) return false;
  let protectedContent = false;
  if (isCollection(node)) visit(node, (_key, child) => {
    if (isNode(child) && (unsafe(child) || child.comment || child.commentBefore)) protectedContent = true;
  });
  return !protectedContent;
}

function editable(map: YAMLMap | null, key: string) {
  if (!map) return true;
  if (unsafe(map)) return false;
  const pair = map.items.find((item) => isScalar(item.key) && item.key.value === key);
  return pair ? !unsafe(pair.key) && canReplace(pair.value) : !!map.range;
}

function fieldList(value: unknown) {
  if (!Array.isArray(value) || value.length > 100 || !value.every((item) => text(item, 240))) {
    throw new Error('当前列设置需要在原文件中编辑。');
  }
  return value as string[];
}

function viewName(view: Record<string, unknown>, index: number) {
  return typeof view.name === 'string' && view.name.trim() ? view.name : '视图 ' + (index + 1);
}

function aliasKey(properties: Record<string, unknown>, property: string) {
  return baseAliasKey(properties, property) ?? (/^(?:file|formula)\./u.test(property) ? property : 'note.' + baseNoteField(property));
}

function aliasSettings(config: Record<string, unknown>, root: YAMLMap, property: string) {
  const properties = config.properties === undefined ? {} : baseRecord(config.properties, '属性配置');
  const key = aliasKey(properties, property);
  const settings = Object.hasOwn(properties, key) ? baseRecord(properties[key], '列配置') : {};
  const outer = root.get('properties', true);
  const inner = isMap(outer) ? outer.get(key, true) : undefined;
  const canEdit = outer === undefined ? editable(root, 'properties') : isMap(outer) && !unsafe(outer) &&
    (inner === undefined ? editable(outer, key) : isMap(inner) && editable(inner, 'displayName'));
  const alias = typeof settings.displayName === 'string' ? settings.displayName : '';
  return { key, alias, canEdit };
}

function parseFilterWithFormulas(filters: unknown, formulaNames: Set<string>): BaseFilter {
  if (filters === undefined) return { mode: 'and', conditions: [] };
  const checkCondition = (expr: string) => {
    const trimmed = expr.trim();
    if (/^formula\./u.test(trimmed)) {
      const ref = /^formula\.([\p{L}_][\p{L}\p{N}_-]*)/u.exec(trimmed)?.[1];
      if (!ref || !formulaNames.has(ref)) throw new Error('当前筛选引用了未定义公式，请在原文件中编辑。');
    }
    // 传递简易公式桩以便 parseBaseCondition 允许已有公式字段
    return parseBaseCondition(expr, {
      compiled: new Map([...formulaNames].map((n) => [n, { kind: 'literal', value: null }])),
      compileErrors: new Map(),
      evaluate: () => null,
    });
  };
  if (typeof filters === 'string') return { mode: 'and', conditions: [checkCondition(filters)] };
  const group = baseRecord(filters, '筛选条件');
  const [mode, ...rest] = Object.keys(group) as BaseFilter['mode'][];
  const entries = group[mode];
  if (rest.length || !filterModes.includes(mode) || !Array.isArray(entries) || entries.length > 20 ||
      !entries.every((entry) => typeof entry === 'string')) throw new Error('当前筛选需要在原文件中编辑。');
  return { mode, conditions: entries.map(checkCondition) };
}

export function describeBaseEditor(source: string, revision: string, index: number | null, notes: NoteProperty[]): BaseEditorState {
  const { config, views, root, map, view } = readContext(source, index);
  const locked: BaseEditorState['locked'] = {};
  for (const key of fieldKeys) if (!editable(map, key)) locked[key] = protectedText;
  if (!editable(root, 'filters')) locked.globalFilters = protectedText;
  if (!editable(root, 'formulas')) locked.formulas = protectedText;

  let formulas: Record<string, string> = {};
  try {
    formulas = parseFormulasRecord(config.formulas);
  } catch (error) {
    locked.formulas = error instanceof Error ? error.message : protectedText;
  }
  const formulaNames = new Set(Object.keys(formulas));

  let globalFilters: BaseFilter = { mode: 'and', conditions: [] };
  try {
    globalFilters = parseFilterWithFormulas(config.filters, formulaNames);
  } catch (error) {
    locked.globalFilters = error instanceof Error ? error.message : protectedText;
  }

  const existing = (key: 'order' | 'filters' | 'sort' | 'groupBy' | 'summaries', read: () => void) => {
    try { read(); } catch (error) { locked[key] = error instanceof Error ? error.message : protectedText; }
  };
  const fields: BaseViewFields = {
    name: index === null ? '' : viewName(view, index),
    type: view.type === 'cards' ? 'cards' : 'table',
    order: [defaultProperty],
    filters: { mode: 'and', conditions: [] },
    sort: [],
    groupBy: null,
    summaries: {},
    image: typeof view.image === 'string' && view.image.trim() ? view.image.trim() : null,
    limit: typeof view.limit === 'number' && Number.isSafeInteger(view.limit) && view.limit >= 0 ? view.limit : null,
  };
  existing('order', () => { if (view.order !== undefined) fields.order = fieldList(view.order); });
  existing('filters', () => { fields.filters = parseFilterWithFormulas(view.filters, formulaNames); });
  existing('sort', () => { fields.sort = parseSort(view.sort); });
  existing('groupBy', () => { fields.groupBy = parseGroupBy(view.groupBy); });
  existing('summaries', () => { fields.summaries = parseSummaries(view.summaries); });
  if (view.limit !== undefined && fields.limit === null) locked.limit = '当前行数上限需要在原文件中编辑。';
  if (view.image !== undefined && fields.image === null) locked.image = '当前封面图配置需要在原文件中编辑。';

  const arrayFields = new Set<string>();
  const properties = new Set<string>([...fileFields, ...fields.order, ...fields.sort.map(({ property }) => property)]);
  if (fields.groupBy) properties.add(fields.groupBy.property);
  if (fields.image) properties.add(fields.image);
  for (const name of formulaNames) properties.add('formula.' + name);
  for (const entry of [...fields.filters.conditions, ...globalFilters.conditions]) {
    if ('property' in entry) properties.add(entry.property);
  }
  for (const note of notes) {
    for (const [field, val] of Object.entries(note.properties)) {
      if (Array.isArray(val)) arrayFields.add('note.' + field);
      if (text(field) && !note.unsupportedFields?.includes(field) && properties.size < 500) properties.add('note.' + field);
    }
  }
  const aliasKeysByView = views.map((candidate) => (Array.isArray(candidate.order) ? candidate.order : [defaultProperty])
    .flatMap((key) => text(key, 240) ? [aliasKey(config.properties === undefined ? {} : baseRecord(config.properties, '属性配置'), key)] : []));
  const options = [...properties].map((property) => {
    const { key, alias, canEdit } = aliasSettings(config, root, property);
    const isFormula = formulaNameFor(property) !== null;
    return {
      property,
      alias,
      label: baseNoteField(property),
      usedBy: views.flatMap((item, i) => aliasKeysByView[i].includes(key) ? [viewName(item, i)] : []),
      aliasEditable: canEdit,
      groupable: !arrayFields.has(property),
      ...(isFormula ? { formula: true } : {}),
    };
  });
  return {
    revision,
    fields,
    locked,
    options,
    globalFilter: config.filters !== undefined,
    globalFilters,
    formulas,
  };
}

type Edit = { start: number; end: number; text: string };

class SourceEdits {
  private readonly edits: Edit[] = [];
  private readonly newline: string;
  private readonly source: string;

  constructor(source: string) {
    this.source = source;
    this.newline = /\r\n|\n|\r/u.exec(source)?.[0] ?? '\n';
  }

  private add(start: number, end: number, text: string) {
    this.edits.push({ start, end, text });
  }

  private lineStart(offset: number) {
    return Math.max(this.source.lastIndexOf('\n', offset - 1), this.source.lastIndexOf('\r', offset - 1)) + 1;
  }

  private lineEndWithNewline(offset: number) {
    let i = offset;
    while (i < this.source.length && this.source[i] !== '\n' && this.source[i] !== '\r') i++;
    if (this.source[i] === '\r' && this.source[i + 1] === '\n') return i + 2;
    if (this.source[i] === '\n' || this.source[i] === '\r') return i + 1;
    return i;
  }

  append(node: YAMLMap | YAMLSeq, entry: string) {
    if (!node.range || unsafe(node)) throw new Error(protectedText);
    const [start, end] = node.range;
    if (node.flow) {
      const close = end - 1;
      const trailingComma = this.source.slice(start + 1, close).trimEnd().endsWith(',');
      this.add(close, close, (node.items.length && !trailingComma ? ', ' : '') + entry);
      return;
    }
    const indent = ' '.repeat(start - this.lineStart(start) - (start === 1 && this.source.startsWith('\uFEFF') ? 1 : 0));
    const line = indent + entry.replaceAll('\n', this.newline + indent);
    const endOnLine = this.lineStart(end) === end;
    this.add(end, end, (endOnLine ? '' : this.newline) + line + (endOnLine || end < this.source.length ? this.newline : ''));
  }

  private removeEntry(map: YAMLMap, index: number, key: Node, value: Node) {
    const start = key.range![0];
    const valueEnd = value.range![1];
    const trimmedEnd = start + this.source.slice(start, valueEnd).trimEnd().length;
    if (map.flow) {
      const next = map.items[index + 1]?.key;
      const previous = map.items[index - 1]?.value;
      if (isNode(next) && next.range && /^\s*,\s*$/u.test(this.source.slice(trimmedEnd, next.range[0]))) {
        this.add(start, next.range[0], '');
      } else if (isNode(previous) && previous.range && /^\s*,\s*$/u.test(this.source.slice(previous.range[1], start))) {
        this.add(previous.range[1], trimmedEnd, '');
      } else if (map.items.length === 1) {
        this.add(start, trimmedEnd, '');
      } else throw new Error(protectedText);
      return;
    }
    if (this.lineStart(start) === this.lineStart(trimmedEnd)) {
      // 单行键值对：保留行前的序列短横线和行尾注释。
      this.add(start, trimmedEnd, '');
      return;
    }
    // 多行块级键值对：校验前导仅为空白（非序列短横线）且尾部行无注释。
    const rowStart = this.lineStart(start);
    const lead = this.source.slice(rowStart, start);
    if (!/^[ \t]*$/u.test(lead)) throw new Error(protectedText);
    const rowEnd = this.lineEndWithNewline(trimmedEnd);
    const trailing = this.source.slice(trimmedEnd, rowEnd);
    if (!/^[ \t]*(?:\r\n|\r|\n)?$/u.test(trailing)) throw new Error(protectedText);
    this.add(rowStart, rowEnd, '');
  }

  update(map: YAMLMap, changes: Map<string, unknown>) {
    const additions: string[] = [];
    for (const [key, value] of changes) {
      if (!editable(map, key)) throw new Error(protectedText);
      const index = map.items.findIndex((item) => isScalar(item.key) && item.key.value === key);
      if (index === -1) {
        if (value !== undefined) additions.push(JSON.stringify(key) + ': ' + JSON.stringify(value));
        continue;
      }
      const entry = map.items[index];
      const node = entry.value as Node;
      if (value === undefined) this.removeEntry(map, index, entry.key as Node, node);
      else {
        const [start, end] = node.range!;
        const trimmedEnd = start + this.source.slice(start, end).trimEnd().length;
        this.add(start, trimmedEnd, JSON.stringify(value));
      }
    }
    if (additions.length) this.append(map, additions.join(map.flow ? ', ' : '\n'));
  }

  private blockSeqSlice(sequence: YAMLSeq, index: number) {
    const item = sequence.items[index];
    if (!isNode(item) || !item.range || !canReplace(item)) throw new Error(protectedText);
    const startLine = this.lineStart(item.range[0]);
    const prefix = this.source.slice(startLine, item.range[0]);
    if (!/^[ \t]*-[ \t]+$/u.test(prefix)) throw new Error(protectedText);
    const nextItem = sequence.items[index + 1];
    const end = isNode(nextItem) && nextItem.range
      ? this.lineStart(nextItem.range[0])
      : this.lineEndWithNewline(item.range[0] + this.source.slice(item.range[0], item.range[1]).trimEnd().length);
    const segment = this.source.slice(startLine, end);
    if (segment.includes('#')) throw new Error(protectedText);
    return { start: startLine, end, text: segment };
  }

  removeSeqItem(sequence: YAMLSeq, index: number) {
    if (sequence.flow) {
      const item = sequence.items[index];
      if (!isNode(item) || !item.range || !canReplace(item)) throw new Error(protectedText);
      const [start, end] = item.range;
      const next = sequence.items[index + 1];
      const prev = sequence.items[index - 1];
      if (isNode(next) && next.range && /^\s*,\s*$/u.test(this.source.slice(end, next.range[0]))) {
        this.add(start, next.range[0], '');
      } else if (isNode(prev) && prev.range && /^\s*,\s*$/u.test(this.source.slice(prev.range[1], start))) {
        this.add(prev.range[1], end, '');
      } else throw new Error(protectedText);
      return;
    }
    const slice = this.blockSeqSlice(sequence, index);
    this.add(slice.start, slice.end, '');
  }

  swapSeqItems(sequence: YAMLSeq, first: number, second: number) {
    if (first > second) [first, second] = [second, first];
    if (sequence.flow) {
      const a = sequence.items[first];
      const b = sequence.items[second];
      if (!isNode(a) || !a.range || !canReplace(a) || !isNode(b) || !b.range || !canReplace(b)) throw new Error(protectedText);
      const textA = this.source.slice(a.range[0], a.range[1]);
      const textB = this.source.slice(b.range[0], b.range[1]);
      this.add(a.range[0], a.range[1], textB);
      this.add(b.range[0], b.range[1], textA);
      return;
    }
    const sliceA = this.blockSeqSlice(sequence, first);
    const sliceB = this.blockSeqSlice(sequence, second);
    const norm = (value: string) => value.endsWith(this.newline) ? value : value + this.newline;
    const replacementA = norm(sliceB.text);
    const replacementB = sliceB.text.endsWith(this.newline) ? norm(sliceA.text) : sliceA.text.replace(/(?:\r\n|\r|\n)$/u, '');
    this.add(sliceA.start, sliceA.end, replacementA);
    this.add(sliceB.start, sliceB.end, replacementB);
  }

  finish() {
    let result = '';
    let offset = 0;
    for (const edit of this.edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
      if (edit.start < offset) throw new Error(protectedText);
      result += this.source.slice(offset, edit.start) + edit.text;
      offset = edit.end;
    }
    return result + this.source.slice(offset);
  }
}

function validatedChanges(value: unknown) {
  const raw = baseRecord(value, '视图修改');
  const changes = new Map<string, unknown>();
  for (const [key, field] of Object.entries(raw)) {
    switch (key) {
      case 'name':
        if (!text(field)) throw new Error('请输入有效的视图名称。');
        changes.set(key, field.trim());
        break;
      case 'type':
        if (field !== 'table' && field !== 'cards') throw new Error('视图类型必须是表格或卡片。');
        changes.set(key, field as BaseViewType);
        break;
      case 'order':
        changes.set(key, fieldList(field));
        break;
      case 'sort':
        changes.set(key, parseSort(field));
        break;
      case 'filters':
        changes.set(key, serializeFilter(field));
        break;
      case 'groupBy': {
        if (field === null) {
          changes.set(key, undefined);
        } else {
          const parsed = parseGroupBy(field);
          if (!parsed || !propertyId(parsed.property)) throw new Error('分组字段无效。');
          changes.set(key, parsed);
        }
        break;
      }
      case 'summaries': {
        const parsed = parseSummaries(field);
        changes.set(key, Object.keys(parsed).length ? parsed : undefined);
        break;
      }
      case 'image':
        if (field === null || field === '') {
          changes.set(key, undefined);
        } else if (propertyId(field)) {
          changes.set(key, field.trim());
        } else {
          throw new Error('封面图字段无效。');
        }
        break;
      case 'limit':
        if (field !== null && (typeof field !== 'number' || !Number.isSafeInteger(field) || field < 0)) {
          throw new Error('行数上限须为非负整数，或留空。');
        }
        changes.set(key, field ?? undefined);
        break;
      case 'aliases':
      case 'globalFilters':
      case 'formulas':
        break;
      default:
        throw new Error(invalidChange);
    }
  }
  return { raw, changes };
}

function aliasUpdates(value: unknown, config: Record<string, unknown>, root: YAMLMap, order: unknown) {
  const changes = new Map<string, string | null>();
  if (value === undefined) return changes;
  if (!Array.isArray(value) || value.length > 100) throw new Error(invalidChange);
  for (const item of value) {
    const { property, label } = baseRecord(item, '列别名');
    if (label !== null && !text(label)) throw new Error('请输入有效的列别名。');
    if (!text(property, 240)) throw new Error('列别名对应的列无效。');
    if (label !== null && (!Array.isArray(order) || !order.includes(property))) throw new Error('列别名对应的列无效。');
    const settings = aliasSettings(config, root, property);
    if (!settings.canEdit || changes.has(settings.key)) throw new Error('列别名无法安全修改。');
    changes.set(settings.key, label === null ? null : label.trim());
  }
  return changes;
}

function setKey(record: Record<string, unknown>, key: string, value: unknown) {
  if (value === undefined) Reflect.deleteProperty(record, key);
  else Object.defineProperty(record, key, { value, enumerable: true, configurable: true, writable: true });
}

function uniqueViewName(views: Record<string, unknown>[], base: string) {
  const names = new Set(views.map((item, i) => viewName(item, i)));
  let candidate = base + ' 副本';
  let seq = 2;
  while (names.has(candidate)) candidate = `${base} 副本 ${seq++}`;
  return candidate;
}

export function changeBaseView(source: string, index: number | null, value: BaseViewPatch) {
  const { config, views, root, sequence, map, view } = readContext(source, index);
  const { raw, changes } = validatedChanges(value);
  if (index === null && !changes.has('name')) throw new Error('请输入视图名称。');
  if (changes.has('name') && views.some((item, i) => i !== index && item.name === changes.get('name'))) {
    throw new Error('已有同名视图。');
  }

  const currentFormulas = new Set(Object.keys(config.formulas && typeof config.formulas === 'object' ? config.formulas as Record<string, unknown> : {}));
  if (changes.has('filters')) parseFilterWithFormulas(view.filters, currentFormulas);
  if (changes.has('sort')) parseSort(view.sort);
  if (changes.has('order') && view.order !== undefined) fieldList(view.order);
  if (changes.has('groupBy') && view.groupBy !== undefined) parseGroupBy(view.groupBy);
  if (changes.has('summaries') && view.summaries !== undefined) parseSummaries(view.summaries);
  if (changes.has('limit') && view.limit !== undefined &&
      (typeof view.limit !== 'number' || !Number.isSafeInteger(view.limit) || view.limit < 0)) throw new Error(protectedText);

  const selected = index ?? views.length;
  const expectedView: Record<string, unknown> = map ? view : { type: changes.get('type') ?? 'table', order: [defaultProperty] };
  const edits = new SourceEdits(source);
  const aliases = aliasUpdates(raw.aliases, config, root, changes.get('order') ?? expectedView.order ?? [defaultProperty]);
  if (map) edits.update(map, changes);
  for (const [key, field] of changes) setKey(expectedView, key, field);
  if (!map) {
    const entry = sequence.flow ? JSON.stringify(expectedView) : Object.entries(expectedView)
      .map(([key, field], position) => (position ? '  ' : '- ') + key + ': ' + JSON.stringify(field)).join('\n');
    edits.append(sequence, entry);
    views.push(expectedView);
    (config.views as unknown[]).push(expectedView);
  }

  const rootChanges = new Map<string, unknown>();

  if (raw.globalFilters !== undefined) {
    if (!editable(root, 'filters')) throw new Error(protectedText);
    if (config.filters !== undefined) parseFilterWithFormulas(config.filters, currentFormulas);
    if (raw.globalFilters === null) {
      rootChanges.set('filters', undefined);
      setKey(config, 'filters', undefined);
    } else {
      const serialized = serializeFilter(raw.globalFilters);
      const list = Object.values(serialized)[0];
      if (!list.length) {
        rootChanges.set('filters', undefined);
        setKey(config, 'filters', undefined);
      } else {
        rootChanges.set('filters', serialized);
        setKey(config, 'filters', serialized);
      }
    }
  }

  if (raw.formulas !== undefined) {
    if (!editable(root, 'formulas')) throw new Error(protectedText);
    const formulaPatch = baseRecord(raw.formulas, '公式修改');
    const existingFormulas = parseFormulasRecord(config.formulas);
    const nextFormulas: Record<string, string> = { ...existingFormulas };
    for (const [name, expr] of Object.entries(formulaPatch)) {
      if (!formulaIdentifier.test(name) || name.length > 60) throw new Error('公式名称无效。');
      if (expr === null || expr === '') {
        delete nextFormulas[name];
      } else {
        if (typeof expr !== 'string' || !expr.trim()) throw new Error('公式表达式不能为空。');
        compileFormula(expr.trim());
        nextFormulas[name] = expr.trim();
      }
    }
    if (Object.keys(nextFormulas).length > 50) throw new Error('同一数据库最多定义 50 个公式。');
    const nextValue = Object.keys(nextFormulas).length ? nextFormulas : undefined;
    rootChanges.set('formulas', nextValue);
    setKey(config, 'formulas', nextValue);
  }

  if (aliases.size) {
    const properties = config.properties === undefined ? {} : baseRecord(config.properties, '属性配置');
    const propertiesNode = root.get('properties', true);
    const propertyMapChanges = new Map<string, unknown>();
    for (const [key, label] of aliases) {
      const settings = Object.hasOwn(properties, key) ? baseRecord(properties[key], '列配置') : {};
      const node = isMap(propertiesNode) ? propertiesNode.get(key, true) : undefined;
      if (label === null) {
        setKey(settings, 'displayName', undefined);
        if (Object.keys(settings).length) {
          if (isMap(node)) edits.update(node, new Map([['displayName', undefined]]));
          setKey(properties, key, settings);
        } else {
          propertyMapChanges.set(key, undefined);
          setKey(properties, key, undefined);
        }
      } else {
        if (isMap(node)) edits.update(node, new Map([['displayName', label]]));
        else propertyMapChanges.set(key, { displayName: label });
        setKey(settings, 'displayName', label);
        setKey(properties, key, settings);
      }
    }
    if (isMap(propertiesNode)) {
      if (Object.keys(properties).length === 0) {
        rootChanges.set('properties', undefined);
        setKey(config, 'properties', undefined);
      } else if (propertyMapChanges.size) {
        edits.update(propertiesNode, propertyMapChanges);
        config.properties = properties;
      }
    } else if (Object.keys(properties).length) {
      rootChanges.set('properties', properties);
      config.properties = properties;
    }
  }

  if (rootChanges.size) edits.update(root, rootChanges);

  const updated = edits.finish();
  if (new TextEncoder().encode(updated).length > baseFileLimit) throw new Error('数据库文件大小超出当前版本的处理上限。');
  if (!isDeepStrictEqual(parseBaseDocument(updated).config, config)) throw new Error(protectedText);
  return { updated, selected };
}

export function manageBaseView(source: string, action: BaseViewAction) {
  const { config, views, sequence } = readContext(source, action.view);
  const edits = new SourceEdits(source);
  let selected = action.view;

  if (action.kind === 'duplicate') {
    if (views.length >= 50) throw new Error('同一数据库最多保存 50 个视图。');
    const cloned = structuredClone(views[action.view]);
    const nextName = uniqueViewName(views, viewName(cloned, action.view));
    cloned.name = nextName;
    const entry = sequence.flow
      ? JSON.stringify(cloned)
      : Object.entries(cloned)
        .map(([key, field], position) => (position ? '  ' : '- ') + key + ': ' + JSON.stringify(field))
        .join('\n');
    edits.append(sequence, entry);
    views.push(cloned);
    (config.views as unknown[]).push(cloned);
    selected = views.length - 1;
  } else if (action.kind === 'delete') {
    if (views.length <= 1) throw new Error('至少需要保留一个视图。');
    edits.removeSeqItem(sequence, action.view);
    views.splice(action.view, 1);
    (config.views as unknown[]).splice(action.view, 1);
    selected = Math.min(action.view, views.length - 1);
  } else if (action.kind === 'move') {
    const target = action.view + (action.direction === 'up' ? -1 : 1);
    if (target < 0 || target >= views.length) return { updated: source, selected: action.view };
    edits.swapSeqItems(sequence, action.view, target);
    const list = config.views as unknown[];
    [list[action.view], list[target]] = [list[target], list[action.view]];
    selected = target;
  } else {
    throw new Error(invalidChange);
  }

  const updated = edits.finish();
  if (new TextEncoder().encode(updated).length > baseFileLimit) throw new Error('数据库文件大小超出当前版本的处理上限。');
  if (!isDeepStrictEqual(parseBaseDocument(updated).config, config)) throw new Error(protectedText);
  return { updated, selected };
}

// Parsed base configurations contain only plain records, scalars and arrays.
function isDeepStrictEqual(a: unknown,b: unknown): boolean {
  if (Object.is(a,b)) return true;
  if (!a || !b || typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b)) return false;
  const x=a as Record<string,unknown>,y=b as Record<string,unknown>;
  const keys=Object.keys(x);
  return keys.length===Object.keys(y).length && keys.every(k=>Object.hasOwn(y,k)&&isDeepStrictEqual(x[k],y[k]));
}
