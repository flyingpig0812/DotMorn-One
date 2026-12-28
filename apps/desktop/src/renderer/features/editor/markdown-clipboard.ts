import { markdownLanguage } from '@codemirror/lang-markdown';
type Tree = ReturnType<typeof markdownLanguage.parser.parse>;

// 仅解码解析器确认的单个实体，结果只作为文本使用。
export function entityText(raw: string) {
  if (!/^&(?:[a-z][a-z0-9]*|#(?:\d+|x[\da-f]+));$/i.test(raw)) return raw;
  const el = document.createElement('textarea');
  el.innerHTML = raw;
  return el.value;
}

type Edit = { from: number; to: number; text: string };
type Pair = { start: number; left: number; right: number; end: number };
export function copyRange(doc: string, from: number, to: number, tree: Tree = markdownLanguage.parser.parse(doc)) {
  const edits: Edit[] = [],
    pairs: Pair[] = [];
  function replace(a: number, b: number, text = '') {
    if (b > from && a < to && a < b) edits.push({ from: a, to: b, text });
  }
  function wrap(start: number, left: number, right: number, end: number) {
    if (right <= left || left >= to || right <= from) return;
    pairs.push({ start, left, right, end });
    replace(start, left);
    replace(right, end);
  }
  tree.iterate({
    from,
    to,
    enter(node) {
      const { name, from: a, to: b } = node;
      const n = node.node;
      if (name === 'CodeBlock') return false;
      if (name === 'FencedCode') {
        const code = n.getChildren('CodeText');
        if (code.length) wrap(a, code[0].from, code[code.length - 1].to, b);
        else replace(a, b);
        return false;
      }
      if (['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode'].includes(name)) {
        const first = n.firstChild,
          last = n.lastChild;
        if (first && last) wrap(a, first.to, last.from, b);
        if (name === 'InlineCode') return false;
      }
      if (name === 'Link' || name === 'Image' || name === 'Autolink') {
        const marks = n.getChildren('LinkMark');
        if (doc[a - 1] === '[' && doc[b] === ']') {
          const pipe = doc.indexOf('|', a + 1);
          wrap(a - 1, pipe >= 0 && pipe < b ? pipe + 1 : a + 1, b - 1, b + 1);
        } else if (marks.length >= 2) wrap(a, marks[0].to, marks[1].from, b);
        else if (name === 'Autolink') wrap(a, a + 1, b - 1, b);
      }
      if (name === 'URL' || name === 'LinkTitle') return false;
      if (name === 'Paragraph' || name === 'TableCell' || /^ATXHeading/.test(name)) {
        const raw = doc.slice(a, b);
        for (const m of raw.matchAll(/(?<!\\)(?:(==)([^\n]+?)==|<(u|mark|sup|sub|kbd)>([^\n]+?)<\/\3>)/gi)) {
          const start = a + m.index,
            end = start + m[0].length;
          if (start >= to || end <= from) continue;
          let inner = tree.resolveInner(start, 1);
          while (
            inner.parent &&
            inner.from >= a &&
            inner.to <= b &&
            !['InlineCode', 'URL', 'LinkTitle'].includes(inner.name)
          )
            inner = inner.parent;
          if (['InlineCode', 'URL', 'LinkTitle'].includes(inner.name)) continue;
          wrap(start, start + (m[1] ? 2 : m[3].length + 2), end - (m[1] ? 2 : m[3].length + 3), end);
        }
      }
      if (['HeaderMark', 'ListMark', 'QuoteMark', 'TaskMarker'].includes(name)) {
        let end = b;
        while (doc[end] === ' ' || doc[end] === '\t') end++;
        replace(a, end);
      }
      if (name === 'Entity') replace(a, b, entityText(doc.slice(a, b)));
      if (name === 'Escape') replace(a, a + 1);
      if (name === 'HTMLTag' && /^<br\s*\/?>$/i.test(doc.slice(a, b))) replace(a, b, '\n');
      if (name === 'TableDelimiter') {
        const parent = n.parent!;
        if (parent.name === 'Table') replace(a, b + (doc[b] === '\n' ? 1 : 0));
        else replace(a, b, a === parent.from || b === parent.to ? '' : '\t');
      }
    },
  });
  let plain = '',
    cursor = from;
  for (const edit of edits.sort((x, y) => x.from - y.from || y.to - x.to)) {
    if (edit.to <= cursor) continue;
    plain += doc.slice(cursor, edit.from) + edit.text;
    cursor = edit.to;
  }
  plain += doc.slice(cursor, to);

  // 已选中的源码保持原样。仅对从格式内容内部切开的边界补上外层标记。
  let prefix = '',
    suffix = '';
  for (const p of pairs.sort((x, y) => x.start - y.start || y.end - x.end)) {
    if (from > p.start && from < p.right) prefix += doc.slice(p.start, Math.min(from, p.left));
    if (to > p.left && to < p.end) suffix = doc.slice(Math.max(to, p.right), p.end) + suffix;
  }
  return { plain, markdown: prefix + doc.slice(from, to) + suffix };
}

function table(rows: string[][]) {
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
  if (!width || width > 256 || width * rows.length > 100000) return '';
  const line = (row: string[]) =>
    '| ' +
    Array.from({ length: width }, (_, i) =>
      (row[i] ?? '').trim().replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|'),
    ).join(' | ') +
    ' |';
  return [line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n');
}

function convertHtml(html: string, plain: boolean) {
  // template 内容保持惰性，不挂载外部 HTML，不加载图片和脚本。
  const template = document.createElement('template');
  template.innerHTML = html;
  function render(node: Node, depth: number): string {
    if (depth > 64) throw Error('粘贴内容嵌套过深');
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/[\t\n\r ]+/g, ' ');
    if (!(node instanceof HTMLElement) && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return '';
    const el = node as HTMLElement,
      tag = el.localName;
    if (
      ['script', 'style', 'head', 'iframe', 'object', 'template', 'noscript', 'link', 'meta'].includes(tag) ||
      el.hidden
    )
      return '';
    if (tag === 'br') return '\n';
    if (tag === 'img') return el.getAttribute('alt') || '';
    if (tag === 'pre' || tag === 'code') {
      const raw = el.textContent || '';
      if (plain) return raw;
      let width = tag === 'pre' ? 3 : 1;
      for (const run of raw.matchAll(/\x60+/g)) width = Math.max(width, run[0].length + 1);
      const fence = '\x60'.repeat(width);
      return tag === 'pre'
        ? '\n\n' + fence + '\n' + raw.replace(/\n$/, '') + '\n' + fence + '\n\n'
        : fence + raw + fence;
    }
    if (tag === 'table') {
      const rows = Array.from((el as HTMLTableElement).rows, (r) =>
        Array.from(r.cells, (c) => render(c, depth + 1).trim()),
      );
      const result = plain ? '' : table(rows);
      return '\n\n' + (result || rows.map((r) => r.join('\t')).join('\n')) + '\n\n';
    }
    let text = Array.from(node.childNodes, (c) => render(c, depth + 1)).join('');
    if (!tag || !text.trim()) return text;
    const wrap = (left: string, right = left) => {
      text = text.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a, s, b) => a + left + s + right + b);
    };
    if (!plain) {
      const { fontWeight, fontStyle, textDecoration, textDecorationLine } = el.style;
      const decoration = textDecoration + ' ' + textDecorationLine;
      if (
        (tag === 'b' && fontWeight !== 'normal') ||
        tag === 'strong' ||
        fontWeight === 'bold' ||
        Number(fontWeight) >= 600
      )
        wrap('**');
      if (tag === 'i' || tag === 'em' || fontStyle === 'italic') wrap('*');
      if (['s', 'strike', 'del'].includes(tag) || decoration.includes('line-through')) wrap('~~');
      if (tag === 'u' || (decoration.includes('underline') && tag !== 'a')) wrap('<u>', '</u>');
      if (tag === 'mark') wrap('==');
      if (tag === 'a') {
        const href = el.getAttribute('href')?.trim() || '';
        if (/^(?:https?:\/\/|mailto:|#)/i.test(href) && !/[<>\r\n]/.test(href))
          wrap('[', '](' + href.replace(/[\s()]/g, (c) => '%' + c.charCodeAt(0).toString(16)) + ')');
      }
    }
    if (/^h[1-6]$/.test(tag))
      return '\n\n' + (plain ? '' : '#'.repeat(Number(tag[1])) + ' ') + text.trim() + '\n\n';
    if (tag === 'li')
      return (plain ? '' : el.parentElement?.localName === 'ol' ? '1. ' : '- ') + text.trim() + '\n';
    if (tag === 'blockquote' && !plain) return '\n\n' + text.trim().replace(/^/gm, '> ') + '\n\n';
    if (['p', 'div', 'ul', 'ol', 'section', 'article', 'blockquote'].includes(tag))
      return '\n\n' + text.trim() + '\n\n';
    return text;
  }
  return render(template.content, 0)
    .trim()
    .replace(/\n{3,}/g, '\n\n');
}

export const internalType = 'application/x-dotmorn-markdown';
export function pasteText(data: DataTransfer, plain: boolean) {
  const text = data.getData('text/plain') || data.getData('text/uri-list');
  const internal = data.getData(internalType);
  const normalized = internal.replace(/\r\n/g, '\n');
  if (internal && normalized === text.replace(/\r\n/g, '\n'))
    return plain ? copyRange(normalized, 0, normalized.length).plain : text;
  const md = data.getData('text/markdown');
  if (md) return plain ? copyRange(md, 0, md.length).plain : md;
  const html = data.getData('text/html');
  if (plain && text) return text;
  if (html && html.length <= 4 * 1024 ** 2) {
    try {
      const result = convertHtml(html, plain);
      if (result) return result;
    } catch {
      /* 不支持的富文本退回剪贴板文字 */
    }
  }
  if (!plain && text.includes('\t')) {
    const rows = text
      .replace(/\r\n?/g, '\n')
      .replace(/\n$/, '')
      .split('\n')
      .map((s) => s.split('\t'));
    if (rows.length > 1 && rows[0].length > 1 && rows.every((r) => r.length === rows[0].length))
      return table(rows) || text;
  }
  return text;
}
