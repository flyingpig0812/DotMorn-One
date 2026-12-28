import type { Root, RootContent } from 'mdast';
import type { Options } from './MarkdownSettings.tsx';
import type { Range } from './markdown.ts';

export function extras({ o, items }: { o: Options; items: Range[] }) {
  return (tree: Root) => {
    const byLine = new Map(items.map((h) => [h.line, h]));
    function walk(parent: Root | RootContent) {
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
            data: { hProperties: { dataCallout: 'DETAILS', dataTitle: match[2], dataFold: match[1] ? '+' : '-' } },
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
        if (first?.type === 'text') {
          const match =
            /^\[!(NOTE|INFO|TIP|IMPORTANT|WARNING|CAUTION|DANGER|SUCCESS|FAILURE|QUESTION|EXAMPLE|QUOTE|TODO|BUG)\]([+-]?)[ \t]*([^\n]*)\n?/i.exec(
              first.value,
            );
          if (match) {
            parent.data = {
              hProperties: { dataCallout: match[1].toUpperCase(), dataFold: match[2], dataTitle: match[3] },
            };
            first.value = first.value.slice(match[0].length);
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
              walk(children[i]);
              continue;
            }
          }
        }
        if (node.type === 'text') {
          const parts: RootContent[] = [];
          let last = 0;
          for (const match of node.value.matchAll(/(?<!\\)(\^|~)([^\s~^]+?)\1|\n/g)) {
            const [raw, marker, content] = match;
            if (raw === '\n' ? !o.soft : marker === '~' && !o.subscript) continue;
            if (match.index! > last) parts.push({ type: 'text', value: node.value.slice(last, match.index) });
            parts.push(
              raw === '\n'
                ? { type: 'break' }
                : {
                    type: 'emphasis',
                    data: { hName: marker === '~' ? 'sub' : 'sup' },
                    children: [{ type: 'text', value: content }],
                  },
            );
            last = match.index! + raw.length;
          }
          if (last) {
            if (last < node.value.length) parts.push({ type: 'text', value: node.value.slice(last) });
            children.splice(i, 1, ...parts);
            i += parts.length - 1;
          }
        } else walk(node);
      }
      if (
        !o.highlight ||
        !['paragraph', 'strong', 'emphasis', 'delete', 'heading', 'tableCell', 'link'].includes(parent.type)
      )
        return;
      const out: RootContent[] = [],
        buffer: RootContent[] = [];
      let inside = false;
      for (const child of children) {
        if (child.type !== 'text' || !child.value.includes('==')) {
          (inside ? buffer : out).push(child);
          continue;
        }
        for (const [i, value] of child.value.split('==').entries()) {
          if (i) {
            if (inside)
              out.push({ type: 'emphasis', data: { hName: 'mark' }, children: buffer.splice(0) } as RootContent);
            inside = !inside;
          }
          if (value) (inside ? buffer : out).push({ type: 'text', value });
        }
      }
      if (inside) out.push({ type: 'text', value: '==' }, ...buffer);
      children.splice(0, children.length, ...out);
    }
    walk(tree);
  };
}
