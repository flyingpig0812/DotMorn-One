import { escapedAt, type SourceSpan } from '../../../shared/md-mask.ts';
import type { Tree, SyntaxNode } from '@lezer/common';

export const inlineDefaults = {
  highlight: true,
  html: true,
  subscript: false,
  comments: true,
  math: true,
  mentions: true,
  mentionAvatars: true,
};
export type InlineOptions = typeof inlineDefaults;
export type InlineTag = 'sub' | 'sup' | 'del' | 'mark' | 'mention' | 'math';
export type InlineSpan = SourceSpan & { tag: InlineTag; width: number };
const never = () => false;

// The same delimiter policy is used on source lines, rendered text and plain copy.
// Reject operators, numeric ranges and escaped delimiters. A delimiter in a
// code span, link destination or formula cannot open or close a style outside it.
export function inlineSpans(
  line: string,
  options: InlineOptions = inlineDefaults,
  protectedAt: (pos: number) => boolean = never,
) {
  const result: InlineSpan[] = [];
  const blocked = (n: number) => escapedAt(line, n) || protectedAt(n);
  if (options.math && line.includes('$')) {
    for (const m of line.matchAll(/(?<!\$)\$(?![$\s])((?:\\.|[^$\\\r\n])+?)(?<!\s)\$(?!\$)/g)) {
      const from = m.index!,
        to = from + m[0].length;
      if (!blocked(from) && !blocked(to - 1)) result.push({ from, to, tag: 'math', width: 1 });
    }
  }
  let mathIndex = 0;
  const mathCount = result.length;
  function inFormula(at: number) {
    while (mathIndex < mathCount && result[mathIndex].to <= at) mathIndex++;
    return mathIndex < mathCount && result[mathIndex].from <= at;
  }
  let mark = -1;
  for (const m of line.matchAll(/(?<![=])==(?!=)|(?<!~)~[^\s~\r\n]+?~(?!~)|\^[\p{L}\p{N}+\-=()./]+\^/gu)) {
    const from = m.index!,
      to = from + m[0].length;
    if (inFormula(from) || blocked(from) || blocked(to - 1)) continue;
    if (m[0] === '==') {
      if (!options.highlight) continue;
      if (mark !== -1 && !/\s/.test(line[from - 1]) && !line.slice(mark + 2, from).includes('\n')) {
        result.push({ from: mark, to, width: 2, tag: 'mark' });
        mark = -1;
      } else if (
        line[to] &&
        !/\s/.test(line[to]) &&
        !(/[a-zA-Z\d_]/.test(line[from - 1] || '') && /[a-zA-Z\d_]/.test(line[to]))
      )
        mark = from;
      continue;
    }
    if (m[0][0] === '^' && /[\dA-Za-z]/.test(line[to] || '')) continue;
    if (/\d/.test(line[from - 1] || '') && /\d/.test(line[from + 1]) && /\d/.test(line[to] || '')) continue;
    if (m[0][0] === '~' && /\d/.test(line[from - 1] || '') && /\d/.test(line[from + 1])) continue;
    result.push({ from, to, width: 1, tag: m[0][0] === '^' ? 'sup' : options.subscript ? 'sub' : 'del' });
  }
  if (options.mentions && line.includes('@')) {
    mathIndex = 0;
    let previous = -1;
    for (const m of line.matchAll(/@(?:\p{Script=Han}{1,16}|[\p{L}_][\p{L}\p{N}_-]{0,39})/gu)) {
      const from = m.index!,
        to = from + m[0].length;
      if (
        (from !== previous && from > 0 && !/[\s，、。：；,;:（(【\[\u3000]/.test(line[from - 1])) ||
        blocked(from) ||
        inFormula(from) ||
        /[\p{L}\p{N}_-]/u.test(line[to] || '') ||
        /^\.[a-z0-9]/i.test(line.slice(to, to + 2))
      )
        continue;
      result.push({ from, to, tag: 'mention', width: 1 });
      previous = to;
    }
  }
  return result.sort((a, b) => a.from - b.from || b.to - a.to);
}

export function initial(name: string) {
  return Array.from(name)[0]?.toUpperCase() ?? '';
}

export function literalText(value: string) {
  return value.replace(/\\([!-/:-@[-\x60{-~])/g, '$1');
}

export function protectedInline(tree: Tree, position: number) {
  for (let n: SyntaxNode | null = tree.resolveInner(position, 1); n; n = n.parent) {
    if (/^(?:InlineCode|CodeBlock|FencedCode|URL|LinkTitle|LinkReference|Image|Table|HTMLBlock)$/.test(n.name))
      return true;
  }
  return false;
}

export function labelKey(raw: string) {
  return raw
    .replace(/^\[|\]$/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}
export type LinkDefinition = { href: string; title?: string; from: number; to: number; footnote: boolean };
export function definitions(text: string, tree: Tree) {
  const links = new Map<string, LinkDefinition>();
  if (!/\]:/.test(text)) return links;
  tree.iterate({
    enter(ref) {
      if (ref.name !== 'LinkReference') return;
      const n = ref.node,
        label = n.getChild('LinkLabel'),
        url = n.getChild('URL'),
        title = n.getChild('LinkTitle');
      if (!label || !url) return;
      const key = labelKey(text.slice(label.from, label.to));
      if (!links.has(key))
        links.set(key, {
          href: literalText(text.slice(url.from, url.to).replace(/^<|>$/g, '')),
          title: title ? literalText(text.slice(title.from + 1, title.to - 1)) : undefined,
          from: n.from,
          to: n.to,
          footnote: false,
        });
    },
  });
  for (const m of text.matchAll(/^ {0,3}\[(\^[^\]\r\n]+)\]:[ \t]*(.*)$/gm)) {
    const at = m.index!,
      key = labelKey(m[1]);
    let node: SyntaxNode | null = tree.resolve(at + m[0].indexOf('['), 1);
    while (node && !/^(?:FencedCode|CodeBlock|HTMLBlock)$/.test(node.name)) node = node.parent;
    if (!node) links.set(key, { from: at, to: at + m[0].length, href: '#' + key, title: m[2], footnote: true });
  }
  return links;
}

export function referenceFor(node: SyntaxNode, text: string, refs: Map<string, LinkDefinition>) {
  if (!refs.size || node.getChild('URL')) return;
  const label = node.getChild('LinkLabel');
  const marks = node.getChildren('LinkMark');
  if (marks.length < 2) return;
  const ref = label && labelKey(text.slice(label.from, label.to));
  return refs.get(ref || labelKey(text.slice(marks[0].to, marks[1].from)));
}
