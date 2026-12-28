import { applyStyle, insertSnippet, snippets, styles, type Extra } from './format-state.ts';
import { readLocal } from '../../lib/local.ts';
import { selectableLanguage } from './code-languages.ts';
import { editTable, type TableAction } from './markdown-tools.ts';
import { isolateHistory, redo, undo } from '@codemirror/commands';
import { EditorSelection, Text } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export type FormatAction =
  | Extra
  | 'undo'
  | 'redo'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'inline-code'
  | 'quote'
  | 'bullet'
  | 'number'
  | 'task'
  | 'link'
  | 'code-block'
  | 'table'
  | 'rule'
  | { heading: number }
  | { table: TableAction };

const listMarker = /^(?:[-+*]|\d{1,9}[.)])[ \t]+/;
const taskMarker = /^(?:[-+*]|\d{1,9}[.)])[ \t]+\[[ xX]\](?:[ \t]+|$)/;

function longestBackticks(text: string) {
  let count = 0;
  for (const match of text.matchAll(/\x60+/g)) count = Math.max(count, match[0].length);
  return count;
}

function toText(value: string) {
  return Text.of(value.split('\n'));
}

function wrap(view: EditorView, prefix: string, suffix: string) {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const { from, to } = range;
    const start = from - prefix.length;
    const end = to + suffix.length;
    const edit = state.doc.sliceString(from, to);
    const surrounding =
      start >= 0 &&
      end <= state.doc.length &&
      state.doc.sliceString(start, from) === prefix &&
      state.doc.sliceString(to, end) === suffix &&
      (start === 0 || state.doc.sliceString(start - 1, start) !== prefix[0]) &&
      (end === state.doc.length || state.doc.sliceString(end, end + 1) !== suffix[0]);
    if (surrounding) {
      return {
        changes: { from: start, to: end, insert: toText(edit) },
        range: EditorSelection.range(start, start + edit.length),
      };
    }
    return {
      changes: { from, to, insert: toText(prefix + edit + suffix) },
      range: EditorSelection.range(from + prefix.length, from + prefix.length + edit.length),
    };
  });
  view.dispatch({
    ...changes,
    userEvent: 'input.format',
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
  });
}

function selectedLines(state: EditorState) {
  const lineNumbers = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.empty ? range.to : range.to - 1).number;
    for (let number = first; number <= last; number++) lineNumbers.add(number);
  }
  return [...lineNumbers].sort((a, b) => a - b).map((number) => state.doc.line(number));
}

function prefixLines(
  view: EditorView,
  pattern: RegExp,
  prefix: (index: number) => string,
  stripFirst?: RegExp,
  keepMatched = false,
) {
  const lines = selectedLines(view.state).map((line) => {
    const indent = /^[ \t]*/.exec(line.text)?.[0].length ?? 0;
    const content = line.text.slice(indent);
    return { from: line.from + indent, content, match: pattern.exec(content) };
  });
  const remove = lines.every((line) => line.match);
  const changes = view.state.changes(
    lines.flatMap(({ from, content, match }, index) => {
      if (keepMatched && !remove && match) return [];
      const replace = match?.[0].length ?? stripFirst?.exec(content)?.[0].length ?? 0;
      return [{ from, to: from + replace, insert: remove ? '' : prefix(index) }];
    }),
  );
  view.dispatch({
    changes,
    selection: view.state.selection.map(changes, 1),
    userEvent: 'input.format',
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
  });
}

function heading(view: EditorView, level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 6) return;
  const marker = '#'.repeat(level);
  prefixLines(view, new RegExp('^' + marker + '(?:[ \\t]+|$)'), () => marker + ' ', /^#{1,6}(?:[ \t]+|$)/);
}

function insertLink(view: EditorView) {
  const changes = view.state.changeByRange((range) => {
    const label = range.empty
      ? '链接文字'
      : view.state.doc.sliceString(range.from, range.to).replace(/\n/g, ' ').replace(/[[\]]/g, '\\$&');
    const url = 'https://';
    const text = '[' + label + '](' + url + ')';
    const editFrom = range.empty ? range.from + 1 : range.from + label.length + 3;
    return {
      changes: { from: range.from, to: range.to, insert: text },
      range: EditorSelection.range(editFrom, editFrom + (range.empty ? label.length : url.length)),
    };
  });
  view.dispatch({
    ...changes,
    userEvent: 'input.format',
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
  });
}

function insertBlock(view: EditorView, kind: 'code-block' | 'table' | 'rule') {
  const { state } = view;
  const { from, to } = state.selection.main;
  if (kind === 'code-block') {
    const text = state.doc.sliceString(from, to);
    const longest = Math.max(2, longestBackticks(text));
    const fence = '\x60'.repeat(longest + 1);
    const pref = readLocal<string>('defaultCode', 'recent');
    const lang = pref === 'recent' ? readLocal('recentCode', '') : pref;
    const start =
      (from === state.doc.lineAt(from).from ? '' : '\n\n') + fence + (selectableLanguage(lang) ? lang : '') + '\n';
    const end = '\n' + fence + (to === state.doc.lineAt(to).to ? '' : '\n\n');
    view.dispatch({
      changes: { from, to, insert: toText(start + text + end) },
      selection: EditorSelection.range(from + start.length, from + start.length + text.length),
      userEvent: 'input.format',
      annotations: isolateHistory.of('full'),
      scrollIntoView: true,
    });
    return;
  }

  // 表格和分隔线插入到当前行下面，保留用户原先选中的文字。
  const position = state.doc.lineAt(to).to;
  const content = kind === 'table' ? '| 列 1 | 列 2 |\n| --- | --- |\n|  |  |' : '---';
  const before = state.doc.lineAt(to).text ? '\n\n' : '\n';
  const after = '\n\n';
  const anchor =
    position + before.length + (kind === 'table' ? content.indexOf('\n|  |') + 3 : content.length + after.length);
  view.dispatch({
    changes: { from: position, insert: toText(before + content + after) },
    selection: { anchor },
    userEvent: 'input.format',
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
  });
}

export function format(view: EditorView, action: FormatAction) {
  if (view.state.readOnly) return;
  if (typeof action === 'object' && 'table' in action) {
    if (!editTable(view, action.table))
      return '请将光标放在标准 Markdown 表格中。表头、分隔行及最后一列不能删除，复杂表格请编辑源码。';
  } else if (typeof action === 'object') heading(view, action.heading);
  else
    switch (action) {
      case 'undo':
        undo(view);
        break;
      case 'redo':
        redo(view);
        break;
      case 'inline-code': {
        const longest = view.state.selection.ranges.reduce(
          (max, { from, to }) => Math.max(max, longestBackticks(view.state.doc.sliceString(from, to))),
          0,
        );
        const marker = '\x60'.repeat(longest + 1);
        wrap(view, marker, marker);
        break;
      }
      case 'quote':
        prefixLines(view, /^>[ \t]?/, () => '> ');
        break;
      case 'bullet':
        prefixLines(view, /^[-+*][ \t]+/, () => '- ', listMarker);
        break;
      case 'number':
        prefixLines(view, /^\d{1,9}[.)][ \t]+/, (index) => index + 1 + '. ', listMarker);
        break;
      case 'task':
        prefixLines(view, taskMarker, () => '- [ ] ', listMarker, true);
        break;
      case 'link':
        insertLink(view);
        break;
      default:
        if (action === 'code-block' || action === 'table' || action === 'rule') insertBlock(view, action);
        else if (action === 'clear' || action in styles) applyStyle(view, action as keyof typeof styles | 'clear');
        else {
          const error = insertSnippet(view, action as keyof typeof snippets);
          if (error) return error;
        }
    }
  view.focus();
}
