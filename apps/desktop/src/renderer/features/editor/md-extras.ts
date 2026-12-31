import type { Root, RootContent, Paragraph } from 'mdast';
import { toString } from 'mdast-util-to-string';
import { styleText } from './inline-rich.ts';

function calloutTitle(p: Paragraph) {
  let value = '';
  while (p.children.length) {
    const first = p.children[0];
    if (first.type === 'text' && first.value.includes('\n')) {
      const at = first.value.indexOf('\n') + 1;
      value += first.value.slice(0, at - 1);
      first.value = first.value.slice(at);
      if (first.value) {
        if (first.position)
          first.position.start = { ...first.position.start, offset: (first.position.start.offset ?? 0) + at };
      } else p.children.shift();
      break;
    }
    p.children.shift();
    if (first.type === 'break') break;
    value += toString(first);
  }
  return value.trim();
}
import type { Options } from './MarkdownSettings.tsx';
import type { Range } from './markdown.ts';

export function extras({ o, items }: { o: Options; items: Range[] }) {
  return (tree: Root, file?: { value: unknown }) => {
    const source = String(file?.value ?? '').replace(/^\ufeff/, '');
    const byLine = new Map(items.map((h) => [h.line, h]));
    function walk(parent: Root | RootContent, quote = false) {
      if (!('children' in parent) || (parent.type === 'link' && parent.url === '#')) return;
      const children = parent.children as RootContent[];
      if (o.html && parent.type === 'root') {
        for (let i = 0; i < children.length; i++) {
          const node = children[i];
          if (node.type !== 'html') continue;
          const match = /^<details( open)?>\s*<summary>([^<>\n]+)<\/summary>\s*$/i.exec(node.value);
          if (!match) continue;
          const end = children.findIndex(
            (n, j) => j > i && n.type === 'html' && /^<\/details>\s*$/i.test(n.value),
          );
          if (end < 0) continue;
          const body = children.splice(i, end - i + 1).slice(1, -1);
          children.splice(i, 0, {
            type: 'blockquote',
            data: {
              hProperties: { dataCallout: 'DETAILS', dataTitle: match[2], dataFold: match[1] ? '+' : '-' },
            },
            children: body,
          } as RootContent);
        }
      }
      if (parent.type === 'heading') {
        const h = byLine.get(parent.position?.start.line ?? 0);
        if (h) parent.data = { hProperties: { id: h.id, 'data-md-line': h.line } };
      }
      if (parent.type === 'blockquote' && o.callout && !parent.data?.hProperties?.dataCallout) {
        const p = children[0],
          first = p?.type === 'paragraph' ? p.children[0] : undefined;
        if (
          p?.type === 'paragraph' &&
          first?.type === 'text' &&
          source[first.position?.start.offset ?? -1] !== '\\'
        ) {
          const match =
            /^\[!(NOTE|INFO|TIP|IMPORTANT|WARNING|CAUTION|DANGER|SUCCESS|FAILURE|QUESTION|EXAMPLE|QUOTE|TODO|BUG)\]([+-]?)[ \t]*([^\n]*)\n?/i.exec(
              first.value,
            );
          if (match) {
            const title = calloutTitle(p).replace(/^\[!\w+\][+-]?\s*/, '');
            if (!p.children.length) children.shift();
            parent.data = {
              hProperties: { dataCallout: match[1].toUpperCase(), dataFold: match[2], dataTitle: title },
            };
          }
        }
      }
      if (
        parent.type === 'paragraph' &&
        o.toc &&
        children.length === 1 &&
        children[0].type === 'text' &&
        /^\[toc\]$/i.test(children[0].value.trim())
      ) {
        parent.data = { hProperties: { dataToc: 'yes' } };
        return;
      }
      for (let i = 0; i < children.length; i++) {
        const node = children[i];
        if (node.type === 'inlineMath' && node.position) {
          const raw = source.slice(node.position.start.offset, node.position.end.offset);
          if (/^\$(?!\$)(?:\s|.*\s\$$)/s.test(raw)) {
            children[i] = { type: 'text', value: raw, position: node.position };
            continue;
          }
        }
        if (node.type === 'html' && o.html) {
          if (/^<br\s*\/?>$/i.test(node.value)) {
            children[i] = { type: 'break' };
            continue;
          }
          const tag = /^<(u|kbd|mark|sub|sup)>$/i.exec(node.value)?.[1].toLowerCase();
          if (tag) {
            const j = children.findIndex(
              (c, k) => k > i && c.type === 'html' && c.value.toLowerCase() === '</' + tag + '>',
            );
            if (j > i) {
              const inner = children.splice(i, j - i + 1).slice(1, -1);
              children.splice(i, 0, { type: 'emphasis', data: { hName: tag }, children: inner } as RootContent);
              walk(children[i], quote);
              continue;
            }
          }
        }
        if (node.type !== 'text') walk(node, quote || parent.type === 'blockquote');
      }
      if (
        ['paragraph', 'strong', 'emphasis', 'delete', 'heading', 'tableCell', 'link', 'linkReference'].includes(
          parent.type,
        )
      ) {
        styleText(children, o, source, quote);
      }
    }
    walk(tree);
  };
}
