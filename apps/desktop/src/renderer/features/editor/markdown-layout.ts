import { markdownLanguage } from '@codemirror/lang-markdown';
import { TreeFragment, type SyntaxNode, type Tree } from '@lezer/common';
import { maskMetadata } from '../../../shared/md-mask.ts';
import { layoutDefaults, readPicture, type LayoutOptions, type Pair } from './picture-format.ts';

export type IndentFix = { line: number; at: number; spaces: number; before: string };
type PictureLine = { pair?: Pair; canPair: boolean };
type Layout = {
  text: string;
  fixes: IndentFix[];
  pictures: Map<number, PictureLine>;
  tree?: Tree;
  sourceAt: (pos: number) => number;
  previewAt: (pos: number) => number;
};

const bullet = /^( *)([-+*]) +(\S.*)\r?$/;
const listBlock = /^(BulletList|OrderedList)$/;
function startsOf(lines: string[]) {
  let at = 0;
  return lines.map((line) => {
    const start = at;
    at += line.length + 1;
    return start;
  });
}
function lineAt(starts: number[], at: number) {
  let l = 0,
    r = starts.length;
  while (l < r) {
    const mid = (l + r) >> 1;
    if (starts[mid] <= at) l = mid + 1;
    else r = mid;
  }
  return l - 1;
}

function standalone(tree: Tree, source: string, starts: number[], i: number) {
  const from = starts[i];
  const to = (starts[i + 1] ?? source.length + 1) - 1;
  const raw = source.slice(from, to);
  const lead = /^ *!\[/.exec(raw);
  if (!lead) return;
  const at = from + lead[0].length - 2;
  const image = tree.resolve(at, 1).parent;
  if (image?.name !== 'Image' || image.from !== at || image.to > to || image.parent?.name !== 'Paragraph')
    return;
  const link = image.getChild('URL');
  if (!link) return;
  const dest = source.slice(link.from, link.to).replace(/^<|>$/g, '');
  if (/^(?:[a-z][a-z\d+.-]*:|[/#?])/i.test(dest) || !/\.(?:png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(dest))
    return;
  const suffix = source.slice(image.to, to);
  const { raw: tag, picture } = readPicture(suffix);
  if (suffix.slice(tag.length).trim()) return;
  return {
    image,
    paragraph: image.parent,
    picture,
    legacyRight: tag.trim() === '<!-- mynode-width=0 align=right -->',
  };
}

function neighbor(lines: string[], index: number, step: -1 | 1) {
  let n = index + step;
  while (n >= 0 && n < lines.length && !lines[n].trim()) n += step;
  return n;
}

function ownerLine(lines: string[], i: number, tree: Tree, starts: number[]) {
  // Only bridge a detached picture between consistent sibling list items.
  // A real indented code section (including any non-list code line) must remain code.
  const next = neighbor(lines, i, 1),
    prev = neighbor(lines, i, -1);
  const sibling = bullet.exec(lines[next] ?? ''),
    leaf = bullet.exec(lines[prev] ?? '');
  if (!sibling || !leaf || sibling[1].length < 2 || leaf[1].length <= sibling[1].length) return;
  let parent = prev,
    children = 0;
  while (parent >= 0) {
    const child = bullet.exec(lines[parent]);
    if (!child || child[1] !== leaf[1]) break;
    children++;
    parent = neighbor(lines, parent, -1);
  }
  if (parent < 0) return;
  const head = bullet.exec(lines[parent]);
  if (!head || head[1] !== sibling[1] || head[2] !== sibling[2]) return;
  const marked = /^\*\*[^*\r\n]+\*\*/;
  if (sibling[1].length >= 4) {
    if (!marked.test(head[3]) || !marked.test(sibling[3])) return;
    const code = tree.resolve(starts[next] + sibling[1].length, 1);
    const block = code.name === 'CodeBlock' ? code : code.parent;
    if (block?.name !== 'CodeBlock' || block.parent?.name !== 'Document') return;
    for (let k = next; k <= lineAt(starts, block.to - 1); k++) {
      if (lines[k].trim() && !bullet.test(lines[k])) return;
    }
  } else if (children < 2 && !marked.test(head[3])) return;
  return { parent, next, spaces: head[1].length + 2 };
}

function isListMarker(tree: Tree, lines: string[], starts: number[], i: number) {
  return tree.resolve(starts[i] + lines[i].search(/\S/), 1).name === 'ListMark';
}

function proposals(source: string, tree: Tree, lines: string[], starts: number[], indices: number[]) {
  const fixes: IndentFix[] = [];
  const covered = new Set<number>();
  for (const i of indices) {
    if (!lines[i].startsWith('![')) continue;
    const item = standalone(tree, source, starts, i);
    if (!item || item.paragraph.parent?.name !== 'Document' || item.paragraph.from !== starts[i]) continue;
    const hint = ownerLine(lines, i, tree, starts);
    if (!hint || (!covered.has(hint.parent) && !isListMarker(tree, lines, starts, hint.parent))) continue;
    covered.add(hint.next);
    fixes.push({ line: i + 1, at: starts[i], spaces: hint.spaces, before: lines[i].replace(/\r$/, '') });
  }
  return fixes;
}

function previousBlock(paragraph: SyntaxNode, text: string) {
  const prev = paragraph.prevSibling;
  if (!prev) return;
  if (listBlock.test(prev.name)) return prev;
  if (
    prev.name === 'Paragraph' &&
    !prev.getChild('Image') &&
    !/^\s*(!\[|<|\[TOC\])/i.test(text.slice(prev.from, prev.to))
  )
    return prev;
}

/** Coordinates in CodeMirror are always original UTF-16 offsets. Project only inserted indentation. */
export function analyzeLayout(
  source: string,
  o: LayoutOptions = layoutDefaults,
  getOriginal?: () => Tree,
): Layout {
  const identity = (n: number) => n;
  const layout: Layout = {
    text: source,
    fixes: [],
    pictures: new Map(),
    sourceAt: identity,
    previewAt: identity,
  };
  if (!source.includes('![') || !/^ *!\[/m.test(source)) return layout;
  const lines = source.split('\n'),
    starts = startsOf(lines);
  const indices: number[] = [];
  const visible = maskMetadata(source);
  for (let i = 0; i < lines.length; i++) {
    if (/^ *!\[/.test(lines[i]) && visible[starts[i] + lines[i].indexOf('!')] === '!') indices.push(i);
  }
  if (!indices.length) return layout;
  const original = getOriginal?.() ?? markdownLanguage.parser.parse(source);
  let parsed = original;
  if (o.compatibleLists) {
    const fixes = proposals(source, original, lines, starts, indices);
    if (fixes.length) {
      const fixed = [...lines];
      for (const f of fixes)
        fixed[f.line - 1] = ' '.repeat(f.spaces) + f.before + (lines[f.line - 1].endsWith('\r') ? '\r' : '');
      const projected = fixed.join('\n'),
        offsets = startsOf(fixed);
      // Reparse the affected blocks, retaining the unedited sections of a long note.
      const edits = fixes.map(({ at, line, spaces }) => ({
        fromA: at,
        toA: at,
        fromB: offsets[line - 1],
        toB: offsets[line - 1] + spaces,
      }));
      const fragments = TreeFragment.applyChanges(TreeFragment.addTree(original), edits);
      const checked = markdownLanguage.parser.parse(projected, fragments);
      if (
        fixes.every((f) => {
          const img = standalone(checked, projected, offsets, f.line - 1);
          return (
            img?.paragraph.parent?.name === 'ListItem' &&
            isListMarker(checked, fixed, offsets, neighbor(fixed, f.line - 1, 1))
          );
        })
      ) {
        layout.text = projected;
        layout.fixes = fixes;
        layout.tree = parsed = checked;
        const deltas = new Map(fixes.map((f) => [f.line - 1, f.spaces]));
        layout.previewAt = (n) => {
          const row = lineAt(starts, n);
          return n + offsets[row] - starts[row] + (deltas.get(row) ?? 0);
        };
        layout.sourceAt = (n) => {
          const row = lineAt(offsets, n);
          return starts[row] + Math.max(0, n - offsets[row] - (deltas.get(row) ?? 0));
        };
      }
    }
  }
  const projectedStarts = layout.tree ? startsOf(layout.text.split('\n')) : starts;
  for (const i of indices) {
    const match = standalone(parsed, layout.text, projectedStarts, i);
    if (!match) continue;
    const { paragraph, picture, image } = match;
    const row: PictureLine = { canPair: false };
    layout.pictures.set(i + 1, row);
    if (paragraph.from !== image.from || paragraph.to > (projectedStarts[i + 1] ?? layout.text.length + 1) - 1)
      continue;
    const prev = previousBlock(paragraph, layout.text);
    if (!prev) continue;
    const start = lineAt(projectedStarts, prev.from);
    if (start < 0 || start >= i || i - start > 30 || layout.text.slice(prev.from, prev.to).includes('!['))
      continue;
    row.canPair = true;
    if (!o.imageColumns) continue;
    // The old alignment control wrote width=0 even when the user never set a width.
    // In a nested list only, let the document preference place such a figure.
    const mode =
      match.legacyRight && listBlock.test(prev.name) && paragraph.parent?.name === 'ListItem'
        ? o.imagePlacement
        : (picture.placement ?? o.imagePlacement);
    const auto = mode === 'auto';
    const nestedList = listBlock.test(prev.name) && paragraph.parent?.name === 'ListItem';
    if (auto ? !nestedList : mode !== 'image-left' && mode !== 'image-right') continue;
    row.pair = {
      start: start + 1,
      end: i + 1,
      side: mode === 'image-left' ? mode : 'image-right',
      share: picture.share ?? o.imageShare,
      auto,
    };
  }
  return layout;
}
