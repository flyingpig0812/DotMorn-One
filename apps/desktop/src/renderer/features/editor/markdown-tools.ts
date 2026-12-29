import { tr } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { isolateHistory } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export const widthTag = /^<!-- mynode-width=(\d{1,5})(?: align=(left|center|right))? -->/;
export async function copyText(button: HTMLButtonElement, value: string) {
  try {
    await hostPlatform.shell.copyCode(value);
    button.textContent = tr('editor.copied');
  } catch {
    button.textContent = tr('files.copyFailed');
  }
  setTimeout(() => {
    button.textContent = tr('editor.copyCode');
  }, 1400);
}
import type { TableAction } from './table-actions.ts';
export { tableActions, type TableAction } from './table-actions.ts';

// 只把代码片段之外未转义的竖线作为分隔符。无法无损重排时交还源码编辑。
export function cells(line: string) {
  const out: { start: number; end: number; value: string }[] = [];
  let code = 0,
    start = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && !code) {
      i++;
      continue;
    }
    if (line[i] === '\x60') {
      let size = 1;
      while (line[i + 1] === '\x60') {
        size++;
        i++;
      }
      if (!code) code = size;
      else if (code === size) code = 0;
    } else if (line[i] === '|' && !code) {
      if (start || line.slice(0, i).trim()) out.push({ start, end: i, value: line.slice(start, i) });
      start = i + 1;
    }
  }
  if (!start || code) return [];
  if (line.slice(start).trim()) out.push({ start, end: line.length, value: line.slice(start) });
  return out;
}
export function readTable(doc: Text, a: number, b: number) {
  if (b <= a || b - a > 1000 || doc.line(b).to - doc.line(a).from > 160000) return;
  const table = Array.from({ length: b - a + 1 }, (_, i) => cells(doc.line(a + i).text));
  const cols = table[0].length;
  if (
    !cols ||
    cols * table.length > 4000 ||
    table.some((row) => row.length !== cols) ||
    !table[1].every((c) => /^:?-+:?$/.test(c.value.trim())) ||
    table.slice(2).some((row) => row.every((c) => /^:?-+:?$/.test(c.value.trim())))
  )
    return;
  return table;
}

export function editTable(view: EditorView, action: TableAction, position?: number) {
  const { state } = view,
    { doc } = state,
    head = position ?? state.selection.main.head;
  if (state.readOnly) return false;
  const here = doc.lineAt(head);
  let node = syntaxTree(state).resolve(here.from, 1);
  while (node.parent && node.name !== 'Table') node = node.parent;
  if (node.name !== 'Table' || node.parent?.name !== 'Document') return false;
  const a = doc.lineAt(node.from).number,
    b = doc.lineAt(node.to).number;
  const table = readTable(doc, a, b);
  if (!table) return false;
  const cols = table[0].length;
  let row = here.number - a,
    col = table[row].findIndex((c) => c.end >= head - here.from);
  if (col < 0) col = cols - 1;
  const data = table.map((r) => r.map((c) => c.value));
  if (action === 'next' || action === 'prev') {
    const step = action === 'next' ? 1 : -1;
    const at = (row === 1 ? 0 : row) * cols + col + step;
    row = Math.floor(at / cols);
    if (row === 1) row += step;
    col = (at + cols) % cols;
    if (row < 0 || row >= table.length) return false;
    const cell = table[row][col],
      pos = doc.line(a + row).from + cell.start;
    const anchor = pos + Math.min(cell.value.search(/\S|$/), Math.max(0, cell.value.length - 1));
    view.dispatch({ selection: { anchor, head: anchor + cell.value.trim().length }, scrollIntoView: true });
    return true;
  }
  if (action === '向下插入行' || action === '向上插入行') {
    row = Math.max(2, row + (action === '向下插入行' ? 1 : 0));
    data.splice(row, 0, Array(cols).fill('  '));
  } else if (action === '删除当前行') {
    if (row < 2) return false;
    data.splice(row, 1);
    row = Math.min(row, data.length - 1);
    if (row === 1) row = 0;
  } else if (action === '向右插入列' || action === '向左插入列') {
    if (action === '向右插入列') col++;
    data.forEach((r, i) => r.splice(col, 0, i === 1 ? ' --- ' : '  '));
  } else if (action === '删除当前列') {
    if (cols <= 1) return false;
    data.forEach((r) => r.splice(col, 1));
    col = Math.min(col, cols - 2);
  } else data[1][col] = action === '列左对齐' ? ' :--- ' : action === '列居中' ? ' :---: ' : ' ---: ';
  const lines = data.map((r) => '|' + r.join('|') + '|'),
    from = doc.line(a).from + (a === 1 && doc.line(1).text.startsWith('\ufeff') ? 1 : 0);
  const anchor =
    from +
    lines.slice(0, row).reduce((n, l) => n + l.length + 1, 0) +
    1 +
    data[row].slice(0, col).reduce((n, c) => n + c.length + 1, 0);
  view.dispatch({
    changes: { from, to: doc.line(b).to, insert: lines.join(state.lineBreak) },
    selection: { anchor: position === undefined ? anchor : from },
    annotations: isolateHistory.of('full'),
  });
  return true;
}
