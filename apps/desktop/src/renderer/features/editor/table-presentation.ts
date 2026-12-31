import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { toString } from 'mdast-util-to-string';
import type { PhrasingContent, TableCell } from 'mdast';
import { remarkWikiLinks } from '../../../shared/markdown-knowledge.ts';
import { inlineSpans } from './markdown-inline.ts';
import { extras } from './md-extras.ts';
import { encodeCellPipes } from './table-pipes.ts';
import type { Options } from './MarkdownSettings.tsx';
import type { ImageLoader } from './live-picture.ts';

export type TableContext = {
  o: Options;
  loadImage: ImageLoader;
  openLink: (kind: string, value: string) => void;
};
type Grid = { value: string }[][];

// Parse the grid as one GFM table, preserving inline code, entities, escaped
// punctuation and settings exactly as in the reader. Never inject raw HTML.
export function parseGrid(rows: Grid, o: Options, references: string) {
  const markdown =
    rows.map((row) => '|' + row.map((c) => encodeCellPipes(c.value)).join('|') + '|').join('\n') + references;
  const parser = unified()
    .use(remarkParse)
    .use(remarkGfm, { singleTilde: false })
    .use(remarkWikiLinks)
    .use(extras, { o, items: [] });
  const tree = parser.parse(markdown);
  parser.runSync(tree, { value: markdown });
  const table = tree.children[0];
  if (table?.type !== 'table') return [];
  return table.children.map((row) => row.children);
}

const tags: Record<string, string> = {
  strong: 'strong',
  emphasis: 'em',
  delete: 'del',
  break: 'br',
  inlineCode: 'code',
};
const safeTags = new Set(['mark', 'u', 'sup', 'sub', 'kbd', 'span', 'del']);
export function renderCell(
  cell: HTMLElement,
  parsed: TableCell | undefined,
  raw: string,
  ctx: TableContext,
  measure: () => void,
) {
  if (!parsed) {
    cell.textContent = raw || '\u00a0';
    return;
  }
  const doc = cell.ownerDocument;
  function append(el: HTMLElement, node: PhrasingContent) {
    if (node.type === 'text' && ctx.o.math && node.value.includes('$')) {
      let pos = 0;
      for (const m of inlineSpans(node.value, ctx.o)) {
        if (m.tag !== 'math') continue;
        const span = doc.createElement('span'),
          formula = node.value.slice(m.from + 1, m.to - 1);
        span.textContent = node.value.slice(m.from, m.to);
        span.className = 'dt-live-math';
        el.append(node.value.slice(pos, m.from), span);
        void import('./math-render.ts')
          .then((module) => {
            if (span.isConnected) {
              module.renderInline(span, formula);
              measure();
            }
          })
          .catch(() => {
            /* Retain literal text if the optional math renderer fails to load. */
          });
        pos = m.to;
      }
      el.append(node.value.slice(pos));
      return;
    }
    if (node.type === 'image') {
      const src = node.url,
        alt = node.alt || src;
      if (!src || /^([/#?\\]|[a-z][a-z\d+.-]*:)/i.test(src)) {
        el.append(alt);
        return;
      }
      const img = doc.createElement('img');
      img.alt = alt;
      img.title = node.title || alt;
      img.onload = () => {
        if (img.isConnected) measure();
      };
      el.append(img);
      void ctx
        .loadImage(src)
        .then((url) => {
          if (url && img.isConnected) img.src = url;
          else img.replaceWith(alt);
        })
        .catch(() => img.replaceWith(alt));
      return;
    }
    const props = node.data?.hProperties;
    const preferred = node.data?.hName ?? '';
    if (node.type === 'link') {
      const target = String(props?.dataWikiTarget ?? node.url);
      if (!target || (/^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(target) && !/^https?:\/\//i.test(target))) {
        el.append(toString(node));
        return;
      }
      const a = doc.createElement('a');
      a.href = '#';
      a.className = 'cm-live-link';
      a.title = node.title || target;
      a.onclick = (e) => {
        e.preventDefault();
        if (!e.ctrlKey && !e.metaKey) return;
        e.stopPropagation();
        ctx.openLink(props?.dataWikiTarget ? 'wiki' : 'markdown', target);
      };
      for (const child of node.children) append(a, child);
      el.append(a);
      return;
    }
    const tag = safeTags.has(preferred) ? preferred : tags[node.type];
    if (!tag) {
      el.append(toString(node));
      return;
    }
    const child = doc.createElement(tag);
    if (tag === 'span' && props && String(props.className) === 'dt-mention') {
      child.className = 'dt-mention';
      if (props.dataInitial) child.dataset.initial = String(props.dataInitial);
      child.title = String(props.title ?? '');
    }
    if ('children' in node) for (const c of node.children) append(child, c);
    else if ('value' in node) child.textContent = node.value;
    el.append(child);
  }
  for (const node of parsed.children) append(cell, node);
  if (!cell.hasChildNodes()) cell.textContent = '\u00a0';
}
