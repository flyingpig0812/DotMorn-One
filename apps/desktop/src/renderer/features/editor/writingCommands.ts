import { uiLabel } from '../../../i18n/index.ts';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection } from '@codemirror/state';
import { selectNextOccurrence } from '@codemirror/search';
import { moveLineUp, moveLineDown, copyLineDown, deleteLine, indentMore, indentLess } from '@codemirror/commands';
import { type FormatAction } from './editor-format.ts';
import { selectedFence } from './code-tools.ts';

export const commands: Record<string, (v: EditorView) => unknown> = {
  选中下一匹配: selectNextOccurrence,
  上移行: moveLineUp,
  下移行: moveLineDown,
  复制行: copyLineDown,
  删除行: deleteLine,
  '列选区 · 按所选首尾列': (v) => {
    const doc = v.state.doc,
      r = v.state.selection.main,
      a = doc.lineAt(r.from),
      b = doc.lineAt(r.to);
    const x = r.from - a.from,
      y = r.to - b.from;
    if (b.number - a.number > 3000) return;
    v.dispatch({
      selection: EditorSelection.create(
        Array.from({ length: b.number - a.number + 1 }, (_, i) => {
          const l = doc.line(a.number + i);
          return EditorSelection.range(Math.min(l.to, l.from + x), Math.min(l.to, l.from + y));
        }),
      ),
    });
  },
};
export const slash: [string, FormatAction][] = [
  ['目录 toc', 'toc'],
  ['静态目录', 'staticToc'],
  ['公式 math', 'math'],
  ['流程图 mermaid', 'diagram'],
  ['提示 tip', 'tip'],
  ['警告 warning', 'warning'],
  ['脚注 footnote', 'footnote'],
  ['嵌入 embed', 'embed'],
  ['注释 comment', 'comment'],
  ['引用 quote', 'quote'],
  ['四级标题 h4', { heading: 4 }],
  ['五级标题 h5', { heading: 5 }],
  ['六级标题 h6', { heading: 6 }],
  ['一级标题 h1', { heading: 1 }],
  ['二级标题 h2', { heading: 2 }],
  ['三级标题 h3', { heading: 3 }],
  ['表格 table', 'table'],
  ['任务待办 task todo', 'task'],
  ['链接 link', 'link'],
  ['代码块 code', 'code-block'],
];
export function slashAt(v: EditorView) {
  const s = v.state,
    r = s.selection.main;
  if (!r.empty || s.readOnly || v.composing || selectedFence(s)) return;
  const m = /(?:^|\s)\/([\p{L}\d]{0,15})$/u.exec(s.doc.sliceString(s.doc.lineAt(r.head).from, r.head));
  if (!m || syntaxTree(s).resolveInner(r.head, -1).name === 'InlineCode') return;
  const query = m[1].toLowerCase();
  const items = slash.filter(([label]) => label.includes(query) || uiLabel(label).toLowerCase().includes(query));
  if (items.length) return { items, start: r.head - m[1].length - 1 };
}
export function notify(v: EditorView, type: string) {
  v.dom.dispatchEvent(new CustomEvent('write-tool', { detail: type }));
}
export const writingPlugin = ViewPlugin.fromClass(
  class {
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet) notify(u.view, u.docChanged ? 'changed' : 'moved');
    }
  },
);
export function codeIndent(v: EditorView, out: boolean) {
  if (v.state.readOnly || !selectedFence(v.state)) return false;
  return out ? indentLess(v) : indentMore(v);
}
export type WritingToolsProps = { v: EditorView };
