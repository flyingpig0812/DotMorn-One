import { markdownLanguage } from '@codemirror/lang-markdown';
import { escapedAt } from '../../../shared/md-mask.ts';

// 只把代码片段之外未转义的竖线作为分隔符。无法无损重排时交还源码编辑。
export function cells(line: string) {
  const out: { start: number; end: number; value: string }[] = [];
  let code = 0,
    start = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && !code) {
      i++;
      continue;
    }
    if (line[i] === '\x60') {
      let size = 1;
      while (line[i + 1] === '\x60') {
        size++;
        i++;
      }
      if (!code) code = size;
      else if (code === size) code = 0;
    } else if (line[i] === '|' && !code) {
      if (start || line.slice(0, i).trim()) out.push({ start, end: i, value: line.slice(start, i) });
      start = i + 1;
    }
  }
  if (!start || code) return [];
  if (line.slice(start).trim()) out.push({ start, end: line.length, value: line.slice(start) });
  return out;
}
// Pipes also delimit GFM cells inside backticks. Old notes may already have
// raw pipes there. Escape these in the reading projection, never in the file.
export function encodeCellPipes(value: string) {
  return value.replace(/\|/g, (ch, at) => (escapedAt(value, at) ? ch : '\\|'));
}

export function tableProjection(text: string) {
  const original = { text, sourceAt: (at: number) => at, previewAt: (at: number) => at };
  if (!text.includes('|') || !/\x60[^\r\n]*\|[^\r\n]*\x60/.test(text)) return original;
  const edits: number[] = [];
  const tree = markdownLanguage.parser.parse(text);
  const candidates = new Set<number>();
  function consider(body: string, offset: number) {
    for (const m of body.matchAll(/(?<!\x60)(\x60+)(?!\x60)(.+?)(?<!\x60)\1(?!\x60)/g)) {
      const start = offset + m.index!;
      if (escapedAt(text, start)) continue;
      for (let i = start; i < start + m[0].length; i++)
        if (text[i] === '|' && !escapedAt(text, i)) candidates.add(i);
    }
  }
  tree.iterate({
    enter(node) {
      if (node.name === 'Table') {
        consider(text.slice(node.from, node.to), node.from);
        return false;
      }
      // A pipe in a header may prevent the table node from being created at
      // all. Retry only a paragraph with a matching GFM delimiter row.
      if (node.name !== 'Paragraph') return;
      const body = text.slice(node.from, node.to);
      if (!body.includes('|') || !body.includes('\x60')) return false;
      const lines = body.split('\n');
      for (let i = 1; i < lines.length; i++) {
        const sep = cells(lines[i].replace(/^(?:[ \t]*>[ \t]?)+/, ''));
        if (!sep.length || !sep.every((c) => /^:?-+:?$/.test(c.value.trim()))) continue;
        const header = lines[i - 1].replace(/^(?:[ \t]*>[ \t]?)+/, '');
        if (cells(header).length !== sep.length) continue;
        let end = i + 1;
        while (end < lines.length && lines[end].includes('|')) end++;
        const offset = i === 1 ? 0 : lines.slice(0, i - 1).join('\n').length + 1;
        consider(lines.slice(i - 1, end).join('\n'), node.from + offset);
        i = end;
      }
      return false;
    },
  });
  for (const at of candidates) edits.push(at);
  edits.sort((a, b) => a - b);
  if (!edits.length) return original;
  const parts: string[] = [];
  let last = 0;
  for (const pos of edits) {
    parts.push(text.slice(last, pos), '\\');
    last = pos;
  }
  function shift(position: number, reverse: boolean) {
    let lo = 0,
      hi = edits.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (edits[mid] + (reverse ? mid + 1 : 0) <= position) lo = mid + 1;
      else hi = mid;
    }
    return reverse ? position - lo : position + lo;
  }
  return {
    text: parts.join('') + text.slice(last),
    sourceAt: (at: number) => shift(at, true),
    previewAt: (at: number) => shift(at, false),
  };
}

export function protectTablePipes(source: string) {
  return tableProjection(source).text;
}
