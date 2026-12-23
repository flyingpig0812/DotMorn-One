import { isMap, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import type { NoteProperty, NotePropertyValue } from '../shared/contracts.ts';

const maxYamlLength = 64 * 1024;
const unsupported = '此属性无法安全地在表格里修改，请打开原笔记编辑。';

function yamlRegion(source: string) {
  const bom = source.startsWith('\uFEFF') ? 1 : 0;
  const header = /^---[ \t]*(\r\n|\n|\r|$)/u.exec(source.slice(bom));
  const newline = /\r\n|\n/u.exec(source)?.[0] ?? '\n';
  if (!header) return { start: bom, end: bom, text: '', newline, exists: false };
  const start = bom + header[0].length;
  if (!header[1] || header[1] === '\r') throw new Error('属性区块没有闭合或换行格式不受支持，请打开原笔记编辑。');
  const closer = /^---[ \t]*(?=\r?\n|$)/mu.exec(source.slice(start));
  if (!closer) throw new Error('属性区块没有闭合，请打开原笔记编辑。');
  if (closer.index > maxYamlLength) throw new Error('属性区块太大，请打开原笔记编辑。');
  const end = start + closer.index;
  return { start, end, text: source.slice(start, end), newline: header[1], exists: true };
}

export function isNotePropertyField(field: unknown): field is string {
  return typeof field === 'string' && field.length > 0 && field.length <= 120 &&
    !/[\x00-\x1f\x7f]/u.test(field) && field !== '<<';
}

function singleLine(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 4096 && !/[\x00-\x1f\x7f]/u.test(value);
}

function writableValue(value: unknown): value is NotePropertyValue {
  return singleLine(value) || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) ||
    (Array.isArray(value) && value.length <= 100 && value.every((item) => singleLine(item) && item !== ''));
}

function writableNode(node: Node, text: string): NotePropertyValue | null | undefined {
  if (!node.range || ('anchor' in node && node.anchor) || node.tag) return undefined;
  const raw = text.slice(node.range[0], node.range[1]).trimEnd();
  if (isScalar(node) && !/[\r\n]/u.test(raw)) {
    if (node.value === null || writableValue(node.value)) return node.value;
  } else if (isSeq(node) && (!node.flow || !/[\r\n]/u.test(raw))) {
    const values: string[] = [];
    for (const item of node.items) {
      if (!isScalar(item) || typeof item.value !== 'string' || item.anchor || item.tag || item.comment ||
          item.commentBefore || !item.range || /[\r\n]/u.test(text.slice(item.range[0], item.range[1]))) return undefined;
      values.push(item.value);
    }
    if (writableValue(values)) return values;
  }
  return undefined;
}

function propertyTarget(source: string, field: string) {
  if (!isNotePropertyField(field)) throw new Error('属性名称无效。');
  const region = yamlRegion(source);
  const doc = parseDocument(region.text);
  if (doc.errors.length) throw new Error('YAML 区块包含重复字段或格式错误，请打开原笔记编辑。');
  const map = doc.contents;
  if (doc.warnings.length || (map !== null && (!isMap(map) || map.flow || map.anchor || map.tag))) throw new Error(unsupported);
  const entry = map?.items.find(({ key }) => isScalar(key) && key.value === field);
  const node = entry?.value ?? null;
  const value = node ? writableNode(node, region.text) : null;
  if (value === undefined) throw new Error(unsupported);
  return { region, map, node, value };
}

export function readNoteProperty(source: string, field: string) {
  return propertyTarget(source, field).value;
}

function displayProperty(node: Node | null) {
  if (!node) return '';
  if (isScalar(node)) {
    if (typeof node.value === 'boolean' || (typeof node.value === 'number' && writableValue(node.value))) return node.value;
    return node.value === null ? '' : String(node.value);
  }
  if (isSeq(node)) {
    const values = node.items.map((item) => isScalar(item) && typeof item.value === 'string' ? item.value : null);
    if (values.every((item) => item !== null)) return values;
  }
  return '复杂属性（只读）';
}

export function extractNoteProperties(path: string, title: string, source: string): NoteProperty {
  const result: NoteProperty = { path, title, properties: {} };
  try {
    const { text } = yamlRegion(source);
    const { contents, errors, warnings } = parseDocument(text);
    if (errors.length || warnings.length || (contents !== null && !isMap(contents))) result.invalidProperties = true;
    if (isMap(contents)) {
      if (contents.flow || contents.anchor || contents.tag) result.readOnlyProperties = true;
      const pairs: [string, NotePropertyValue][] = [];
      for (const { key, value } of contents.items) {
        if (!isScalar(key) || typeof key.value !== 'string' || key.value === '<<') {
          result.invalidProperties = true;
          continue;
        }
        const display = displayProperty(value);
        pairs.push([key.value, display]);
        if (value && writableNode(value, text) === undefined) (result.readOnlyFields ??= []).push(key.value);
        if (!value || (isScalar(value) && value.value === null)) (result.nullFields ??= []).push(key.value);
        else if (value.tag || (isScalar(value) ? typeof value.value !== typeof display
          : !isSeq(value) || !Array.isArray(display))) (result.unsupportedFields ??= []).push(key.value);
      }
      result.properties = Object.fromEntries(pairs);
    }
  } catch {
    result.invalidProperties = true;
  }
  return result;
}

function sameValue(a: NotePropertyValue | null, b: NotePropertyValue) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => item === b[index]);
  return a === b;
}

function fieldToken(field: string) {
  return /^[\p{L}_][\p{L}\p{N}_-]*$/u.test(field) && !/^(?:true|false|null)$/iu.test(field) ? field : JSON.stringify(field);
}

export function replaceNoteProperty(source: string, field: string, value: NotePropertyValue) {
  if (!writableValue(value)) throw new Error('请输入有效的单行文本、数字、布尔值或文本列表。');
  const { region, map, node, value: current } = propertyTarget(source, field);
  if (sameValue(current, value)) return source;
  if (current !== null && (typeof current !== typeof value || Array.isArray(current) !== Array.isArray(value))) {
    throw new Error('属性类型已变化，请重新读取原笔记。');
  }
  const serialized = JSON.stringify(value);
  let text: string;
  if (node?.range) {
    const [start, valueEnd] = node.range;
    const span = region.text.slice(start, valueEnd).trimEnd();
    let replacement = serialized;
    if (isSeq(node) && !node.flow && Array.isArray(value)) {
      const lineStart = region.text.lastIndexOf('\n', start - 1) + 1;
      const indent = region.text.slice(lineStart, start);
      replacement = value.length ? value.map((item) => '- ' + JSON.stringify(item)).join(region.newline + indent)
        : (indent ? '' : '  ') + '[]';
    } else if (!span) {
      const prefix = /[ \t]/u.test(region.text[start - 1] ?? '') ? '' : ' ';
      replacement = prefix + replacement + (region.text[start] === '#' ? ' ' : '');
    }
    const offset = region.start + start;
    text = source.slice(0, offset) + replacement + source.slice(offset + span.length);
  } else {
    const mapStart = map?.range?.[0] ?? 0;
    const indent = region.text.slice(region.text.lastIndexOf('\n', mapStart - 1) + 1, mapStart);
    const entry = indent + fieldToken(field) + ': ' + serialized + region.newline;
    const addition = region.exists ? entry : '---' + region.newline + entry + '---' + region.newline;
    text = source.slice(0, region.end) + addition + source.slice(region.end);
  }
  if (!sameValue(readNoteProperty(text, field), value)) throw new Error(unsupported);
  return text;
}
