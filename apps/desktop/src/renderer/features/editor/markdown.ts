import { maskMetadata } from '../../../shared/md-mask.ts';
import Slugger from 'github-slugger';
import { toString } from 'mdast-util-to-string';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

export type Range = { line: number; text: string; level: number; id: string };

const markdown = unified().use(remarkParse).use(remarkGfm);

export function outline(source: string): Range[] {
  const slugger = new Slugger();
  const result: Range[] = [];
  visit(markdown.parse(maskMetadata(source)), 'heading', (node) => {
    const label = toString(node, { includeImageAlt: false, includeHtml: false }).replace(/==(.+?)==/g, '$1');
    const id = slugger.slug(label);
    if (node.position) result.push({ line: node.position.start.line, text: label, level: node.depth, id });
  });
  return result;
}

export function staticToc(items: Range[]) {
  const stack: number[] = [];
  return items
    .map((h) => {
      while (stack.length && stack.at(-1)! >= h.level) stack.pop();
      const prefix = '  '.repeat(stack.length);
      stack.push(h.level);
      return prefix + '- [' + h.text.replace(/([\\[\]])/g, '\\$1') + '](#' + encodeURIComponent(h.id) + ')';
    })
    .join('\n');
}
export function section(source: string, target: string) {
  if (!target) return source;
  const lines = source.split(/\r?\n/);
  if (target.startsWith('^')) {
    const i = lines.findIndex((l) => l.trimEnd().endsWith(target));
    if (i < 0) return '';
    let start = i;
    while (
      start > 0 &&
      lines[start - 1].trim() &&
      !/^\s*#{1,6}\s/.test(lines[start - 1]) &&
      !/^\s*(?:#|[-*+] )/.test(lines[start])
    )
      start--;
    return lines
      .slice(start, i + 1)
      .join('\n')
      .slice(0, -target.length);
  }
  const headings = outline(source);
  const h = headings.find((x) => x.id === target || x.text === target);
  if (!h) return '';
  const end = headings.find((x) => x.line > h.line && x.level <= h.level);
  return lines.slice(h.line - 1, end ? end.line - 1 : undefined).join('\n');
}
