import { syntaxTree } from '@codemirror/language';
import { EditorSelection, Text, type EditorState } from '@codemirror/state';
import { isolateHistory, indentLess, indentMore } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';
import { outline, staticToc } from './markdown.ts';

export const styles = {
  bold: ['**', '**'],
  italic: ['*', '*'],
  strike: ['~~', '~~'],
  highlight: ['==', '=='],
  underline: ['<u>', '</u>'],
  sup: ['<sup>', '</sup>'],
  sub: ['<sub>', '</sub>'],
  kbd: ['<kbd>', '</kbd>'],
} as const;
export const snippets = {
  toc: '[TOC]',
  staticToc: '',
  tip: '> [!TIP] 技巧\n> ',
  warning: '> [!WARNING] 注意\n> ',
  math: '$$\nx^2 + y^2 = z^2\n$$',
  diagram: '~~~mermaid\nflowchart LR\n  A[开始] --> B[结束]\n~~~',
  embed: '![[笔记]]',
  comment: '%%注释%%',
  footnote: '',
  details: '<details>\n<summary>展开</summary>\n\n内容\n\n</details>',
};
type Style = keyof typeof styles;
export type Extra = Style | 'clear' | keyof typeof snippets;
const pairs = [...Object.entries(styles), ['bold', ['__', '__']], ['italic', ['_', '_']]] as [
  Style,
  readonly string[],
][];
export function layers(left: string, right: string) {
  const result: { name: Style; a: string; b: string }[] = [];
  while (result.length < 16) {
    const hit = pairs.find(([, [a, b]]) => left.endsWith(a) && right.startsWith(b));
    if (!hit) break;
    const [name, [a, b]] = hit;
    result.push({ name, a, b });
    left = left.slice(0, -a.length);
    right = right.slice(b.length);
  }
  return result;
}
export function activeStyles(state: EditorState) {
  const { from, to } = state.selection.main;
  const names = new Set<string>();
  for (const p of layers(state.doc.sliceString(Math.max(0, from - 80), from), state.doc.sliceString(to, to + 80)))
    names.add(p.name);
  for (let n = syntaxTree(state).resolveInner(from, 1); n; n = n.parent!) {
    if (n.to < to) continue;
    const name = (
      { StrongEmphasis: 'bold', Emphasis: 'italic', Strikethrough: 'strike', InlineCode: 'inline-code' } as Record<
        string,
        string
      >
    )[n.name];
    if (name) names.add(name);
  }
  return [...names];
}
function protectedAt(state: EditorState, pos: number) {
  for (let n = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent!)
    if (['FencedCode', 'CodeBlock', 'InlineCode', 'URL', 'LinkLabel'].includes(n.name)) return true;
  return false;
}
export function applyStyle(v: EditorView, action: Style | 'clear') {
  const state = v.state;
  const spec = state.changeByRange((range) => {
    let { from, to } = range;
    if (protectedAt(state, from) && state.doc.lineAt(from).number === state.doc.lineAt(to).number)
      return { range };
    let value = state.doc.sliceString(from, to);
    const around = layers(state.doc.sliceString(Math.max(0, from - 80), from), state.doc.sliceString(to, to + 80));
    let left = '',
      right = '';
    if (around.some((p) => p.name === action || action === 'clear')) {
      for (const { name, a, b } of around) {
        from -= a.length;
        to += b.length;
        if (action !== 'clear' && name !== action) {
          left = a + left;
          right += b;
        }
      }
    } else if (action === 'clear') {
      value = value
        .split('\n')
        .map((line, i) => {
          const start = state.doc.line(state.doc.lineAt(from).number + i);
          if (protectedAt(state, Math.max(from, start.from))) return line;
          let clean = line;
          for (let pass = 0; pass < 12; pass++) {
            const prev = clean;
            clean = clean.replace(
              /(\x60+)[^\n]*?\1|\]\([^)\n]*\)|(\*\*?|__?|~~|==)(?=\S)(.+?)\2|<\/?(?:u|kbd|sub|sup|mark)>/gi,
              (raw, _code, mark, body) => (mark ? body : raw.startsWith('<') ? '' : raw),
            );
            if (clean === prev) break;
          }
          return clean;
        })
        .join('\n');
    } else {
      const [a, b] = styles[action];
      const nodeNames = { bold: 'StrongEmphasis', italic: 'Emphasis', strike: 'Strikethrough' } as Record<
        string,
        string
      >;
      let parent = syntaxTree(state).resolveInner(from, 1);
      while (parent && parent.name !== nodeNames[action]) parent = parent.parent!;
      if (
        parent &&
        parent.from < from &&
        parent.to > to &&
        parent.from + a.length <= from &&
        parent.to - b.length >= to
      ) {
        const mark = state.doc.sliceString(parent.from, parent.from + a.length);
        if (from === parent.from + a.length) from -= a.length;
        else left = mark;
        if (to === parent.to - b.length) to += b.length;
        else right = mark;
      } else if (
        value.startsWith(a) &&
        value.endsWith(b) &&
        value.length > a.length + b.length &&
        (a !== '*' || !value.startsWith('**') || value.startsWith('***'))
      ) {
        value = value.slice(a.length, -b.length);
      } else if (value.includes('\n')) {
        value = value
          .split('\n')
          .map((line, i) => {
            const l = state.doc.line(state.doc.lineAt(from).number + i);
            if (protectedAt(state, l.from) || !line.trim()) return line;
            return line.replace(
              /^(\s*(?:(?:#{1,6}|>|[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)*)(.*?)(\s*)$/,
              (_, prefix, body, trail) => prefix + (body ? a + body + b : '') + trail,
            );
          })
          .join('\n');
      } else {
        left = a;
        right = b;
        if (value.trim()) {
          const lead = value.length - value.trimStart().length,
            trail = value.length - value.trimEnd().length;
          from += lead;
          to -= trail;
          value = value.trim();
        }
      }
    }
    const start = from + left.length,
      end = start + value.length;
    return {
      changes: { from, to, insert: Text.of((left + value + right).split('\n')) },
      range: EditorSelection.range(
        range.anchor > range.head ? end : start,
        range.anchor > range.head ? start : end,
      ),
    };
  });
  v.dispatch({ ...spec, userEvent: 'input.format', annotations: isolateHistory.of('full'), scrollIntoView: true });
}
export function insertSnippet(v: EditorView, action: keyof typeof snippets) {
  const { state } = v,
    { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);
  if (protectedAt(state, from)) return '请在代码区域外插入。';
  const text = state.doc.toString();
  if (action === 'footnote') {
    let i = 1;
    while (text.includes('[^' + i + ']')) i++;
    const id = '[^' + i + ']';
    v.dispatch({
      changes: [
        { from: to, insert: id },
        { from: text.length, insert: Text.of(['', '', id + ': ']) },
      ],
      selection: { anchor: text.length + 2 * id.length + 4 },
      scrollIntoView: true,
    });
    return;
  }
  let raw = action === 'staticToc' ? staticToc(outline(text)) : snippets[action];
  if (!raw) return '没有可生成目录的标题。';
  if (action === 'comment' && from !== to) raw = '%%' + state.doc.sliceString(from, to) + '%%';
  const replace = action === 'staticToc' && /^\s*\[toc\]\s*$/i.test(line.text);
  const start = replace ? line.from : from;
  if (!replace && action !== 'comment' && action !== 'embed')
    raw = (from > line.from ? '\n\n' : '') + raw + '\n\n';
  v.dispatch({
    changes: { from: start, to: replace ? line.to : to, insert: Text.of(raw.split('\n')) },
    selection: { anchor: start + raw.length },
    scrollIntoView: true,
  });
}
export function listIndent(view: EditorView, out: boolean) {
  if (!/^\s*(?:[-+*]|\d+[.)]|>)\s/.test(view.state.doc.lineAt(view.state.selection.main.from).text)) return false;
  return out ? indentLess(view) : indentMore(view);
}
