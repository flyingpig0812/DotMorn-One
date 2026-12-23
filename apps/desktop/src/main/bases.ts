import { parseDocument } from 'yaml';
import type {
  BaseComparison,
  BaseCondition,
  BaseFilter,
  BaseGroup,
  BaseGroupBy,
  BaseResult,
  BaseRow,
  BaseSummaryKind,
  BaseViewType,
} from '../shared/bases.ts';
import type { NoteProperty, NotePropertyValue } from '../shared/contracts.ts';
import { valueOrder } from '../shared/property-views.ts';
import { compileFormula, evaluateFormula, type FormulaNode, type FormulaValue } from './base-formulas.ts';
import { isNotePropertyField } from './note-properties.ts';

type RecordData = Record<string, unknown>;
type Reader = (note: NoteProperty, strict?: boolean) => NotePropertyValue | null;
type Filter = (note: NoteProperty) => boolean;
type Scalar = string | number | boolean | null;

const quoted = String.raw`(?:"(?:[^"\\\r\n]|\\.)*"|'[^'\\\r\n]*')`;
const identifier = String.raw`[\p{L}_][\p{L}\p{N}_-]*`;
const propertyRef = String.raw`(?:(?:(?:file|note|formula)\.)?${identifier}|note\[\s*${quoted}\s*\])`;
const scalar = String.raw`(?:${quoted}|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)`;
const comparison = new RegExp(String.raw`^(${propertyRef})\s*(==|!=|>=|<=|>|<)\s*(${scalar})$`, 'u');
const containsCall = new RegExp(String.raw`^(!)?(${propertyRef})\.contains\(\s*(${scalar})\s*\)$`, 'u');
const folderCall = new RegExp(String.raw`^file\.inFolder\(\s*(${quoted})\s*\)$`, 'u');
const tagCall = new RegExp(String.raw`^file\.hasTag\(\s*(${quoted})\s*\)$`, 'u');
const linkCall = new RegExp(String.raw`^file\.hasLink\(\s*(${quoted})\s*\)$`, 'u');
const propertyKey = new RegExp(String.raw`^note\[\s*(${quoted})\s*\]$`, 'u');
const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/u;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !isoDatePattern.test(value)) return false;
  const parsed = Date.parse(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export function baseRecord(value: unknown, label: string): RecordData {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + '必须是 YAML 映射。');
  return value as RecordData;
}

function literal(value: string): Scalar {
  if (value.startsWith("'")) return value.slice(1, -1);
  if (value.startsWith('"') || value === 'true' || value === 'false' || value === 'null') return JSON.parse(value) as Scalar;
  const number = Number(value);
  if (!Number.isFinite(number) || (Number.isInteger(number) && !Number.isSafeInteger(number))) {
    throw new Error('筛选中的数字超出支持范围。');
  }
  return number;
}

function folderOf(path: string) {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
}

const fileProperties: Record<string, Reader> = {
  'file.name': (note) => note.path.split('/').at(-1)!,
  'file.basename': (note) => note.path.split('/').at(-1)!.replace(/\.md$/iu, ''),
  'file.path': (note) => note.path,
  'file.folder': (note) => folderOf(note.path),
  'file.ext': (note) => note.path.split('.').at(-1)!.toLowerCase(),
};

export function baseNoteField(property: string) {
  const bracket = propertyKey.exec(property);
  return bracket ? literal(bracket[1]) as string : property.replace(/^note\./u, '');
}

function noteFieldFor(property: string) {
  const field = baseNoteField(property);
  if (!field || /^(?:file|formula|this)\./u.test(property) || (property.startsWith('note[') && !propertyKey.test(property))) {
    return null;
  }
  return field;
}

export function formulaNameFor(property: string) {
  if (!property.startsWith('formula.')) return null;
  const name = property.slice('formula.'.length);
  return name && new RegExp('^' + identifier + '$', 'u').test(name) ? name : null;
}

export function normalizeSummaryKind(value: unknown): BaseSummaryKind | null {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'count') return 'count';
  if (lower === 'sum') return 'sum';
  if (lower === 'avg' || lower === 'average') return 'avg';
  if (lower === 'min') return 'min';
  if (lower === 'max') return 'max';
  return null;
}

function noteTags(note: NoteProperty): string[] {
  const set = new Set<string>();
  for (const tag of note.tags ?? []) set.add(tag.replace(/^#/u, '').toLowerCase());
  const yamlTags = note.properties.tags;
  if (Array.isArray(yamlTags)) {
    for (const item of yamlTags) set.add(item.replace(/^#/u, '').toLowerCase());
  } else if (typeof yamlTags === 'string' && yamlTags.trim()) {
    set.add(yamlTags.trim().replace(/^#/u, '').toLowerCase());
  }
  return [...set];
}

function matchesTag(note: NoteProperty, expected: string) {
  const needle = expected.trim().replace(/^#/u, '').toLowerCase();
  if (!needle) return false;
  return noteTags(note).some((tag) => tag === needle || tag.startsWith(needle + '/'));
}

function matchesLink(note: NoteProperty, expected: string) {
  const needle = expected.trim().replace(/\.md$/iu, '').toLowerCase();
  if (!needle) return false;
  return (note.links ?? []).some((link) => {
    const clean = link.split('#')[0].trim().replace(/\.md$/iu, '').toLowerCase();
    return clean === needle || clean.split('/').at(-1) === needle;
  });
}

type FormulaEngine = {
  compiled: Map<string, FormulaNode>;
  compileErrors: Map<string, string>;
  evaluate: (name: string, note: NoteProperty, strict?: boolean) => FormulaValue;
};

function createFormulaEngine(rawFormulas: unknown): FormulaEngine {
  const compiled = new Map<string, FormulaNode>();
  const compileErrors = new Map<string, string>();
  if (rawFormulas !== undefined) {
    const record = baseRecord(rawFormulas, '公式配置');
    const entries = Object.entries(record);
    if (entries.length > 50) throw new Error('同一数据库最多定义 50 个公式。');
    for (const [name, source] of entries) {
      if (typeof source !== 'string') {
        compileErrors.set(name, '公式定义必须是文本表达式。');
        continue;
      }
      try {
        compiled.set(name, compileFormula(source));
      } catch (error) {
        compileErrors.set(name, error instanceof Error ? error.message : '公式语法无效。');
      }
    }
  }

  const cache = new WeakMap<NoteProperty, Map<string, { ok: true; value: FormulaValue } | { ok: false; error: string }>>();

  function evaluate(name: string, note: NoteProperty, strict = false, stack = new Set<string>()): FormulaValue {
    if (!compiled.has(name) && !compileErrors.has(name)) {
      throw new Error('找不到公式 formula.' + name + '。');
    }
    const compileError = compileErrors.get(name);
    if (compileError) throw new Error(compileError);
    let noteCache = cache.get(note);
    if (!noteCache) {
      noteCache = new Map();
      cache.set(note, noteCache);
    }
    const cached = noteCache.get(name);
    if (cached) {
      if (cached.ok) return cached.value;
      throw new Error(cached.error);
    }
    if (stack.has(name)) throw new Error('公式存在循环引用：' + name);
    stack.add(name);
    try {
      const value = evaluateFormula(compiled.get(name)!, {
        readProperty: (property) => baseReader(property, engine)(note, strict),
        readFormula: (ref) => evaluate(ref, note, strict, stack),
      });
      noteCache.set(name, { ok: true, value });
      return value;
    } catch (error) {
      const message = error instanceof Error ? error.message : '公式计算失败。';
      noteCache.set(name, { ok: false, error: message });
      throw new Error(message);
    } finally {
      stack.delete(name);
    }
  }

  const engine: FormulaEngine = {
    compiled,
    compileErrors,
    evaluate: (name, note, strict) => evaluate(name, note, strict),
  };
  return engine;
}

function baseReader(property: string, formulas?: FormulaEngine): Reader {
  if (Object.hasOwn(fileProperties, property)) return fileProperties[property];
  const formulaName = formulaNameFor(property);
  if (formulaName) {
    if (!formulas || (!formulas.compiled.has(formulaName) && !formulas.compileErrors.has(formulaName))) {
      throw new Error('当前版本无法读取属性 ' + property + '。');
    }
    return (note, strict = false) => formulas.evaluate(formulaName, note, strict);
  }
  const field = noteFieldFor(property);
  if (!field) throw new Error('当前版本无法读取属性 ' + property + '。');
  return (note, strict = false) => {
    if (note.invalidProperties || note.unsupportedFields?.includes(field)) {
      if (strict) throw new Error(`无法根据「${field}」处理 ${note.path} 的 YAML 属性。`);
      return null;
    }
    return note.nullFields?.includes(field) || !Object.hasOwn(note.properties, field) ? null : note.properties[field];
  };
}

function compare(actual: NotePropertyValue | null, operator: BaseComparison, expected: Scalar) {
  if (operator === 'contains' || operator === '!contains') {
    const needle = expected === null ? '' : String(expected).toLowerCase();
    let matched = false;
    if (Array.isArray(actual)) {
      matched = expected !== null && actual.some((item) => item.toLowerCase() === needle);
    } else if (typeof actual === 'string') {
      matched = expected !== null && actual.toLowerCase().includes(needle);
    }
    return operator === 'contains' ? matched : !matched;
  }
  if (Array.isArray(actual)) throw new Error('筛选暂不支持对列表属性进行相等或大小比较，请使用包含条件。');
  if (operator === '==') return actual === expected;
  if (operator === '!=') return actual !== expected;
  if (actual === null) return false;
  if (typeof actual === 'number' && typeof expected === 'number') {
    switch (operator) {
      case '>': return actual > expected;
      case '>=': return actual >= expected;
      case '<': return actual < expected;
      default: return actual <= expected;
    }
  }
  if (isIsoDate(actual) && isIsoDate(expected)) {
    switch (operator) {
      case '>': return actual > expected;
      case '>=': return actual >= expected;
      case '<': return actual < expected;
      default: return actual <= expected;
    }
  }
  throw new Error('大小比较需要数字或 YYYY-MM-DD 日期属性。');
}

export function basePropertyKeys() {
  return Object.keys(fileProperties);
}

export function baseAliasKey(properties: RecordData, property: string) {
  const field = baseNoteField(property);
  const keys = /^(?:file|formula)\./u.test(property) ? [property] : [property, field, 'note.' + field];
  return keys.find((key) => Object.hasOwn(properties, key));
}

export function parseBaseCondition(source: string, formulas?: FormulaEngine): BaseCondition {
  if (source.length > 1024) throw new Error('筛选条件超过支持长度。');
  const trimmed = source.trim();
  const folder = folderCall.exec(trimmed);
  if (folder) {
    const prefix = (literal(folder[1]) as string).replace(/\/$/u, '');
    if (/[\\\x00-\x1f]/u.test(prefix) || (prefix && prefix.split('/').some((part) => !part || part === '..' || part === '.'))) {
      throw new Error('目录筛选需要笔记库内的相对目录。');
    }
    return { folder: prefix };
  }
  const tag = tagCall.exec(trimmed);
  if (tag) {
    const value = (literal(tag[1]) as string).trim().replace(/^#/u, '');
    if (!value || /[\x00-\x1f]/u.test(value)) throw new Error('标签筛选条件无效。');
    return { tag: value };
  }
  const link = linkCall.exec(trimmed);
  if (link) {
    const value = (literal(link[1]) as string).trim();
    if (!value || /[\x00-\x1f]/u.test(value)) throw new Error('链接筛选条件无效。');
    return { link: value };
  }
  const contains = containsCall.exec(trimmed);
  if (contains) {
    const [, negated, property, expected] = contains;
    baseReader(property, formulas);
    const value = literal(expected);
    return { property, operator: negated ? '!contains' : 'contains', value };
  }
  const statement = comparison.exec(trimmed);
  if (!statement) throw new Error('当前版本无法解析筛选条件 ' + source + '。');
  const [, property, operator, expected] = statement;
  baseReader(property, formulas);
  const value = literal(expected);
  if (!['==', '!='].includes(operator) && typeof value !== 'number' && !isIsoDate(value)) {
    throw new Error('大小比较需要数字或 YYYY-MM-DD 日期值。');
  }
  return { property, operator: operator as BaseComparison, value };
}

function serializePropertyRef(property: string) {
  if (Object.hasOwn(fileProperties, property) || formulaNameFor(property)) return property;
  const field = baseNoteField(property);
  return new RegExp('^' + identifier + '$', 'u').test(field) ? 'note.' + field : 'note[' + JSON.stringify(field) + ']';
}

export function serializeBaseCondition(condition: BaseCondition) {
  if ('folder' in condition) return 'file.inFolder(' + JSON.stringify(condition.folder) + ')';
  if ('tag' in condition) return 'file.hasTag(' + JSON.stringify(condition.tag) + ')';
  if ('link' in condition) return 'file.hasLink(' + JSON.stringify(condition.link) + ')';
  const { property, operator, value } = condition;
  const ref = serializePropertyRef(property);
  if (operator === 'contains' || operator === '!contains') {
    return (operator === '!contains' ? '!' : '') + ref + '.contains(' + JSON.stringify(value) + ')';
  }
  return ref + ' ' + operator + ' ' + JSON.stringify(value);
}

function expression(source: string, formulas: FormulaEngine): Filter {
  const condition = parseBaseCondition(source, formulas);
  if ('folder' in condition) return (note) => condition.folder === '' || note.path.startsWith(condition.folder + '/');
  if ('tag' in condition) return (note) => matchesTag(note, condition.tag);
  if ('link' in condition) return (note) => matchesLink(note, condition.link);
  const read = baseReader(condition.property, formulas);
  return (note) => compare(read(note, true), condition.operator, condition.value);
}

function compileFilter(value: unknown, formulas: FormulaEngine, depth = 0, budget = { remaining: 100 }): Filter {
  if (depth > 12 || --budget.remaining < 0) throw new Error('筛选条件过于复杂。');
  if (typeof value === 'string') return expression(value, formulas);
  const group = baseRecord(value, '筛选条件');
  const [operator, ...otherKeys] = Object.keys(group);
  const children = group[operator];
  if (otherKeys.length || !['and', 'or', 'not'].includes(operator) || !Array.isArray(children)) {
    throw new Error('筛选组必须包含一个 and、or 或 not 条件列表。');
  }
  const filters = children.map((child) => compileFilter(child, formulas, depth + 1, budget));
  if (operator === 'and') return (note) => filters.every((filter) => filter(note));
  if (operator === 'or') return (note) => filters.some((filter) => filter(note));
  return (note) => !filters.some((filter) => filter(note));
}

function sortBy(value: unknown, formulas: FormulaEngine) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) throw new Error('排序需要提供有效的列和方向。');
  return value.map((item) => {
    const { property, direction } = baseRecord(item, '排序项');
    if (typeof property !== 'string' || (direction !== 'ASC' && direction !== 'DESC')) {
      throw new Error('排序项需要列名和 ASC 或 DESC 方向。');
    }
    return { read: baseReader(property, formulas), descending: direction === 'DESC' };
  });
}

export function parseGroupBy(value: unknown): BaseGroupBy | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' && value.trim()) return { property: value.trim(), direction: 'ASC' };
  const record = baseRecord(value, '分组配置');
  const { property, direction = 'ASC' } = record;
  if (typeof property !== 'string' || !property.trim() || (direction !== 'ASC' && direction !== 'DESC')) {
    throw new Error('分组需要提供有效的属性和 ASC 或 DESC 方向。');
  }
  return { property: property.trim(), direction };
}

type GroupOrderRule = { key: string; hidden: boolean };

function parseGroupOrder(value: unknown): GroupOrderRule[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length > 200) throw new Error('分组顺序配置无效。');
  return value.map((item) => {
    if (typeof item === 'string') return { key: item, hidden: false };
    const entry = baseRecord(item, '分组顺序项');
    const rawKey = Object.hasOwn(entry, 'key') ? entry.key : entry.value;
    const key = rawKey === null || rawKey === undefined ? '' : typeof rawKey === 'boolean' ? (rawKey ? '是' : '否') : String(rawKey);
    const hidden = entry.hidden === true || entry.visible === false;
    return { key, hidden };
  });
}

function groupDescriptor(value: NotePropertyValue | null): { key: string; label: string; empty: boolean; sortValue: NotePropertyValue | null } {
  if (Array.isArray(value)) throw new Error('当前版本暂不支持按列表属性分组。');
  if (value === null || value === '') return { key: '__empty__', label: '未设置', empty: true, sortValue: null };
  if (typeof value === 'boolean') return { key: 'bool:' + String(value), label: value ? '是' : '否', empty: false, sortValue: value };
  if (typeof value === 'number') return { key: 'num:' + String(value), label: String(value), empty: false, sortValue: value };
  return { key: 'str:' + value, label: value, empty: false, sortValue: value };
}

function formatSummaryNumber(value: number) {
  const rounded = Math.round(value * 10000) / 10000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function computeSummaries(
  columns: BaseResult['columns'],
  rows: BaseRow[],
  summaryMap: Map<number, BaseSummaryKind>,
): Record<number, string> | undefined {
  if (!summaryMap.size) return undefined;
  const output: Record<number, string> = {};
  for (const [colIndex, kind] of summaryMap) {
    if (colIndex < 0 || colIndex >= columns.length) continue;
    const values = rows.map((row) => row.cells[colIndex]);
    if (kind === 'count') {
      const nonEmpty = values.filter((value) => value !== null && value !== '' && (!Array.isArray(value) || value.length > 0)).length;
      output[colIndex] = `计数 ${nonEmpty}`;
      continue;
    }
    const numbers = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
    if (!numbers.length) {
      output[colIndex] = '—';
      continue;
    }
    if (kind === 'sum') output[colIndex] = `求和 ${formatSummaryNumber(numbers.reduce((a, b) => a + b, 0))}`;
    else if (kind === 'avg') output[colIndex] = `平均 ${formatSummaryNumber(numbers.reduce((a, b) => a + b, 0) / numbers.length)}`;
    else if (kind === 'min') output[colIndex] = `最小 ${formatSummaryNumber(Math.min(...numbers))}`;
    else if (kind === 'max') output[colIndex] = `最大 ${formatSummaryNumber(Math.max(...numbers))}`;
  }
  return Object.keys(output).length ? output : undefined;
}

export function parseBaseDocument(source: string) {
  const document = parseDocument(source);
  if (document.errors.length || document.warnings.length) throw new Error('无法解析数据库的 YAML 配置。');
  const config = baseRecord(document.toJS({ maxAliasCount: 0 }), '数据库配置');
  if (!Array.isArray(config.views) || !config.views.length || config.views.length > 50) {
    throw new Error('数据库需要提供 1 至 50 个视图。');
  }
  const views = config.views.map((view) => baseRecord(view, '视图'));
  return { document, config, views };
}

export function evaluateBase(source: string, notes: NoteProperty[], requested: number | string): BaseResult {
  const result: BaseResult = { views: [], selected: 0, viewType: 'table', columns: [], rows: [], warnings: [], error: null };
  try {
    const { config, views } = parseBaseDocument(source);
    result.views = views.map((view, index) => ({
      name: typeof view.name === 'string' && view.name.trim() ? view.name : '视图 ' + (index + 1),
      type: typeof view.type === 'string' ? view.type : '未知',
    }));
    if (typeof requested === 'string') {
      const target = requested.trim();
      const found = result.views.findIndex((item) => item.name === target);
      if (found < 0) throw new Error('找不到数据库视图「' + target + '」。');
      result.selected = found;
    } else if (Number.isSafeInteger(requested) && requested >= 0 && requested < views.length) {
      result.selected = requested;
    }
    const view = views[result.selected];
    if (view.type !== 'table' && view.type !== 'cards') {
      throw new Error('当前版本仅支持表格和卡片视图。');
    }
    result.viewType = view.type as BaseViewType;
    const limit = view.limit;
    if (limit !== undefined && (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 0)) {
      throw new Error('行数上限需要为非负整数。');
    }
    const groupBy = parseGroupBy(view.groupBy);
    if (view.groupOrder != null && !groupBy) {
      throw new Error('当前版本无法确定分组后应显示哪些行。');
    }
    const groupOrder = parseGroupOrder(view.groupOrder);
    const formulas = createFormulaEngine(config.formulas);
    if (config.summaries != null) result.warnings.push('顶层自定义汇总公式暂不计算，仅计算内置列汇总。');

    const globalFilter = config.filters === undefined ? null : compileFilter(config.filters, formulas);
    const viewFilter = view.filters === undefined ? null : compileFilter(view.filters, formulas);
    const sorting = sortBy(view.sort, formulas);
    const order: unknown = view.order ?? ['file.name'];
    if (!Array.isArray(order) || order.length > 100) throw new Error('视图的列顺序无效。');
    const properties = config.properties === undefined ? {} : baseRecord(config.properties, '属性配置');
    const readers: Reader[] = [];
    const formulaColumns = new Set<number>();

    result.columns = order.map((property: unknown, colIndex: number) => {
      if (typeof property !== 'string' || !property.trim()) throw new Error('表格列名称无效。');
      const field = baseNoteField(property);
      const aliasKey = baseAliasKey(properties, property);
      const options = aliasKey === undefined ? null : baseRecord(properties[aliasKey], '列配置');
      const label = typeof options?.displayName === 'string' ? options.displayName : field;
      const isFormula = formulaNameFor(property) !== null;
      try {
        readers.push(baseReader(property, formulas));
        if (isFormula) formulaColumns.add(colIndex);
      } catch {
        result.warnings.push('无法显示列「' + label + '」。');
        readers.push(() => null);
      }
      const editField = noteFieldFor(property);
      return { property, label, field: isNotePropertyField(editField) ? editField : null, ...(isFormula ? { formula: true } : {}) };
    });

    const summaryByColumn = new Map<number, BaseSummaryKind>();
    if (view.summaries !== undefined && view.summaries !== null) {
      const summariesRecord = baseRecord(view.summaries, '汇总配置');
      for (const [key, rawKind] of Object.entries(summariesRecord)) {
        const kind = normalizeSummaryKind(rawKind);
        if (!kind) {
          result.warnings.push('暂不支持汇总方式：' + key);
          continue;
        }
        const matchIndex = result.columns.findIndex((col) =>
          col.property === key || (col.field !== null && (col.field === key || 'note.' + col.field === key)));
        if (matchIndex >= 0) summaryByColumn.set(matchIndex, kind);
      }
    }

    let imageReader: Reader | null = null;
    if (result.viewType === 'cards' && typeof view.image === 'string' && view.image.trim()) {
      result.imageField = view.image.trim();
      try {
        imageReader = baseReader(result.imageField, formulas);
      } catch {
        result.warnings.push('无法读取封面图字段：' + result.imageField);
      }
    }

    const filtered = notes.filter((note) => (!globalFilter || globalFilter(note)) && (!viewFilter || viewFilter(note)));

    const compareRanked = (a: { keys: (NotePropertyValue | null)[] }, b: { keys: (NotePropertyValue | null)[] }) => {
      for (const [index, { descending }] of sorting.entries()) {
        const left = a.keys[index];
        const right = b.keys[index];
        if (left === null || right === null) {
          if (left !== right) return left === null ? 1 : -1;
        } else {
          const cmp = valueOrder(left, right);
          if (cmp) return descending ? -cmp : cmp;
        }
      }
      return 0;
    };

    const buildRow = (note: NoteProperty): BaseRow => {
      const cells: (NotePropertyValue | null)[] = [];
      const cellErrors: Record<number, string> = {};
      for (let i = 0; i < readers.length; i++) {
        try {
          cells.push(readers[i](note));
        } catch (error) {
          cells.push(null);
          cellErrors[i] = error instanceof Error ? error.message : '计算失败';
        }
      }
      const readOnlyCells = result.columns.flatMap(({ field }, i) => {
        if (formulaColumns.has(i) || Object.hasOwn(cellErrors, i)) return [i];
        return field && (note.invalidProperties || note.readOnlyProperties || note.readOnlyFields?.includes(field)) ? [i] : [];
      });
      let image: string | null | undefined;
      if (imageReader) {
        try {
          const val = imageReader(note);
          image = typeof val === 'string' && val.trim() ? val.trim() : null;
        } catch {
          image = null;
        }
      }
      return {
        path: note.path,
        title: note.title,
        cells,
        ...(readOnlyCells.length ? { readOnlyCells } : {}),
        ...(Object.keys(cellErrors).length ? { cellErrors } : {}),
        ...(image !== undefined ? { image } : {}),
      };
    };

    if (!groupBy) {
      const ranked = filtered.map((note) => ({ note, keys: sorting.map(({ read }) => read(note, true)) }));
      if (sorting.length) ranked.sort(compareRanked);
      result.rows = ranked.slice(0, limit as number | undefined).map(({ note }) => buildRow(note));
      const summaries = computeSummaries(result.columns, result.rows, summaryByColumn);
      if (summaries) result.summaries = summaries;
    } else {
      const readGroup = baseReader(groupBy.property, formulas);
      type Bucket = {
        key: string;
        label: string;
        empty: boolean;
        sortValue: NotePropertyValue | null;
        items: { note: NoteProperty; keys: (NotePropertyValue | null)[] }[];
      };
      const buckets = new Map<string, Bucket>();
      for (const note of filtered) {
        const descriptor = groupDescriptor(readGroup(note, true));
        let bucket = buckets.get(descriptor.key);
        if (!bucket) {
          bucket = { ...descriptor, items: [] };
          buckets.set(descriptor.key, bucket);
        }
        bucket.items.push({ note, keys: sorting.map(({ read }) => read(note, true)) });
      }
      for (const bucket of buckets.values()) {
        if (sorting.length) bucket.items.sort(compareRanked);
      }

      const hiddenLabels = new Set<string>();
      const explicitRank = new Map<string, number>();
      if (groupOrder) {
        groupOrder.forEach((rule, idx) => {
          const normalized = rule.key === '' ? '未设置' : rule.key;
          if (rule.hidden) hiddenLabels.add(normalized);
          else if (!explicitRank.has(normalized)) explicitRank.set(normalized, idx);
        });
      }

      const orderedBuckets = [...buckets.values()]
        .filter((bucket) => !hiddenLabels.has(bucket.label))
        .sort((a, b) => {
          const rankA = explicitRank.get(a.label);
          const rankB = explicitRank.get(b.label);
          if (rankA !== undefined || rankB !== undefined) {
            if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
            return rankA !== undefined ? -1 : 1;
          }
          if (a.empty || b.empty) return a.empty === b.empty ? 0 : a.empty ? 1 : -1;
          const cmp = valueOrder(a.sortValue!, b.sortValue!);
          return groupBy.direction === 'DESC' ? -cmp : cmp;
        });

      let remaining = limit === undefined ? Number.POSITIVE_INFINITY : limit;
      const groups: BaseGroup[] = [];
      const flatRows: BaseRow[] = [];
      for (const bucket of orderedBuckets) {
        if (remaining <= 0) break;
        const slice = bucket.items.slice(0, remaining);
        remaining -= slice.length;
        if (!slice.length) continue;
        const rows = slice.map(({ note }) => buildRow(note));
        const groupSummaries = computeSummaries(result.columns, rows, summaryByColumn);
        groups.push({
          key: bucket.key,
          label: bucket.label,
          count: rows.length,
          ...(bucket.empty ? { empty: true } : {}),
          rows,
          ...(groupSummaries ? { summaries: groupSummaries } : {}),
        });
        flatRows.push(...rows);
      }
      result.groups = groups;
      result.rows = flatRows;
      const totalSummaries = computeSummaries(result.columns, flatRows, summaryByColumn);
      if (totalSummaries) result.summaries = totalSummaries;
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message : '无法读取数据库配置。';
  }
  return result;
}
