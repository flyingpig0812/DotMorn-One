import { displayLocale } from '../../../i18n/format.ts';
import { tr, uiLabel } from '../../../i18n/index.ts';
import { StateField, type EditorState, type Range } from '@codemirror/state';
import { isolateHistory, undo, redo } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { cells, editTable, readTable, tableActions } from './markdown-tools.ts';
import { readLocal, writeLocal } from '../../lib/local.ts';

type Rows = NonNullable<ReturnType<typeof readTable>>;
const clamp = (width: number) => Math.max(76, Math.min(620, width));
const cellAt = (v: EditorView, line: number, col: number) => cells(v.state.doc.line(line).text)[col];

// 输入层单独挂在当前窗口，CodeMirror 重绘表格时不会打断中文输入法。
// 每次有效输入立即写入编辑器。一次单元格编辑共用一个撤销边界。
function startEditing(view: EditorView, first: number, row: number, col: number, element: HTMLElement) {
  if (view.state.readOnly) return;
  const doc = element.ownerDocument,
    win = doc.defaultView!,
    line = first + row;
  const initial = cellAt(view, line, col);
  if (!initial) return;
  const input = doc.createElement('input');
  input.className = 'md-cell-input';
  input.setAttribute('aria-label', tr('editor.editTableCell'));
  input.value = initial.value.trim();
  const box = element.getBoundingClientRect();
  Object.assign(input.style, {
    left: box.left + 'px',
    top: box.top + 'px',
    width: box.width + 'px',
    height: Math.max(32, box.height) + 'px',
  });
  let changed = false,
    expected = view.state.doc;
  const stop = () => {
    input.onblur = null;
    input.remove();
    win.removeEventListener('resize', stop);
    view.scrollDOM.removeEventListener('scroll', stop);
  };
  const apply = () => {
    if (view.state.readOnly || view.state.doc !== expected || !view.dom.isConnected) {
      stop();
      return;
    }
    const current = cellAt(view, line, col);
    if (!current) return;
    let value = input.value.trim();
    // 单独输入的竖线转义，反引号代码片段及已转义内容保留。
    let result = '',
      code = 0;
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (ch === '\\' && !code && i + 1 < value.length) {
        result += ch + value[++i];
        continue;
      }
      if (ch === '\x60') {
        let length = 1;
        while (value[i + 1] === '\x60') {
          length++;
          i++;
        }
        if (!code) code = length;
        else if (code === length) code = 0;
        result += ch.repeat(length);
      } else result += ch === '|' && !code ? '\\|' : ch;
    }
    if (code || /^(?:\\\\)*\\$/.test(result.slice(result.lastIndexOf(' ') + 1))) {
      // 尚未闭合的行内代码以转义形式写入，后续输入补齐时自动还原。
      result = value.replace(/([\x60|])/g, '\\$1');
    }
    const left = current.value.match(/^\s*/)?.[0] ?? '';
    const right = current.value.trim() ? (current.value.match(/\s*$/)?.[0] ?? '') : '';
    let insert = left + result + right;
    if (/(^|[^\\])(\\\\)*\\$/.test(insert)) insert += ' ';
    const base = expected.line(line);
    const next = base.text.slice(0, current.start) + insert + base.text.slice(current.end);
    if (cells(next).length !== cells(base.text).length) {
      input.setCustomValidity('该内容会改变表格结构，请在源码中编辑。');
      input.reportValidity();
      return;
    }
    input.setCustomValidity('');
    if (current.value === insert) return;
    view.dispatch({
      changes: { from: base.from + current.start, to: base.from + current.end, insert },
      userEvent: 'input.type',
      annotations: changed ? [] : [isolateHistory.of('before')],
    });
    expected = view.state.doc;
    changed = true;
  };
  input.oninput = (e) => {
    if (!(e as InputEvent).isComposing) apply();
  };
  input.addEventListener('compositionend', apply);
  input.onblur = stop;
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(key)) {
      e.preventDefault();
      stop();
      (key === 'y' || e.shiftKey ? redo : undo)(view);
      view.focus();
      return;
    }
    if (!['Tab', 'Enter', 'Escape'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!input.checkValidity() && e.key !== 'Escape') {
      input.reportValidity();
      return;
    }
    stop();
    const table = view.dom.querySelector<HTMLElement>('[data-md-table="' + first + '"]');
    if (!table) {
      view.focus();
      return;
    }
    const items = [...table.querySelectorAll<HTMLElement>('[data-cell]')];
    const i = items.findIndex((t) => t.dataset.cell === row + '-' + col);
    const target = items[i + (e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0)];
    if (target) {
      target.focus({ preventScroll: true });
      if (e.key === 'Tab') {
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        target.click();
      }
    } else view.focus();
  };
  doc.body.append(input);
  input.focus({ preventScroll: true });
  input.select();
  win.addEventListener('resize', stop);
  view.scrollDOM.addEventListener('scroll', stop);
}

function contextMenu(view: EditorView, cell: HTMLElement, line: number, col: number, x: number, y: number) {
  const doc = cell.ownerDocument,
    win = doc.defaultView!;
  const menu = doc.createElement('div'),
    original = view.state.doc;
  menu.className = 'file-context-menu md-table-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', tr('editor.tableActions'));
  const close = () => {
    menu.remove();
    doc.removeEventListener('pointerdown', outside, true);
    win.removeEventListener('blur', close);
    win.removeEventListener('resize', close);
    view.scrollDOM.removeEventListener('scroll', close);
  };
  const outside = (e: Event) => {
    if (!menu.contains(e.target as Node)) close();
  };
  const cols = cells(original.line(line).text).length;
  const header = cell.tagName === 'TH';
  for (const action of tableActions) {
    const b = doc.createElement('button');
    b.textContent = uiLabel(action);
    b.setAttribute('role', 'menuitem');
    b.disabled =
      (header && (action === '删除当前行' || action === '向上插入行')) || (cols === 1 && action === '删除当前列');
    b.onclick = () => {
      close();
      if (view.state.doc !== original || !cell.isConnected || view.state.readOnly) return;
      const pos = original.line(line).from + cellAt(view, line, col).start;
      editTable(view, action, pos);
      view.focus();
    };
    menu.append(b);
  }
  menu.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      close();
      cell.focus();
      return;
    }
    const items = [...menu.querySelectorAll<HTMLButtonElement>('button:enabled')];
    if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const index = items.indexOf(doc.activeElement as HTMLButtonElement);
      items[
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      ].focus();
    }
  };
  doc.body.append(menu);
  menu.style.left = Math.max(5, Math.min(x, win.innerWidth - menu.offsetWidth - 6)) + 'px';
  menu.style.top = Math.max(5, Math.min(y, win.innerHeight - menu.offsetHeight - 6)) + 'px';
  doc.addEventListener('pointerdown', outside, true);
  win.addEventListener('blur', close);
  win.addEventListener('resize', close);
  view.scrollDOM.addEventListener('scroll', close);
  menu.querySelector<HTMLButtonElement>('button:enabled')?.focus();
}

class TableWidget extends WidgetType {
  constructor(
    readonly first: number,
    readonly rows: Rows,
    readonly key: string,
    readonly source: string,
  ) {
    super();
  }
  private readonly locale = displayLocale();
  eq(other: TableWidget) {
    if (other.locale !== this.locale) return false;
    return this.first === other.first && this.source === other.source && this.key === other.key;
  }
  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument,
      wrap = doc.createElement('div'),
      table = doc.createElement('table');
    wrap.className = 'md-live-table';
    wrap.dataset.mdTable = String(this.first);
    wrap.append(table);
    const stored = readLocal<number[]>(this.key, []);
    const widths = this.rows[0].map((_, c) => (Number.isFinite(stored[c]) ? clamp(stored[c]) : 158));
    wrap.toggleAttribute(
      'data-sized',
      widths.some((_, i) => Number.isFinite(stored[i])),
    );
    const columns = doc.createElement('colgroup');
    table.append(columns);
    const sizing = widths.map(() => {
      const c = doc.createElement('col');
      columns.append(c);
      return c;
    });
    const resize = () => {
      table.style.width = widths.reduce((a, b) => a + b, 0) + 'px';
      widths.forEach((size, i) => (sizing[i].style.width = size + 'px'));
    };
    resize();
    this.rows.forEach((row, r) => {
      if (r === 1) return;
      const tableRow = table.insertRow();
      row.forEach(({ value }, c) => {
        const cell = doc.createElement(r === 0 ? 'th' : 'td');
        cell.dataset.cell = r + '-' + c;
        cell.tabIndex = 0;
        cell.title = tr('editor.clickToEditRightClickForRow');
        const raw = value.trim();
        renderCell(cell, raw.replace(/\\\|/g, '|') || '\u00a0');
        const separator = this.rows[1][c].value.trim();
        cell.style.textAlign = separator.endsWith(':') ? (separator.startsWith(':') ? 'center' : 'right') : 'left';
        cell.onclick = () => startEditing(view, this.first, r, c, cell);
        cell.oncontextmenu = (e) => {
          e.preventDefault();
          e.stopPropagation();
          contextMenu(view, cell, this.first + r, c, e.clientX, e.clientY);
        };
        cell.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === 'F2') {
            e.preventDefault();
            cell.click();
          } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            const b = cell.getBoundingClientRect();
            contextMenu(view, cell, this.first + r, c, b.left, b.bottom);
          } else if (e.key === 'Escape') view.focus();
        };
        if (r === 0) {
          const grip = doc.createElement('span');
          grip.className = 'md-resize';
          grip.title = tr('editor.dragToResizeColumn');
          grip.onclick = (e) => e.stopPropagation();
          grip.onpointerdown = (e) => {
            e.preventDefault();
            e.stopPropagation();
            grip.setPointerCapture(e.pointerId);
            // 首次拖动从实际显示宽度开始，防止自适应列跳回默认值。
            if (!wrap.hasAttribute('data-sized')) {
              Array.from(tableRow.cells).forEach((el, i) => {
                widths[i] = clamp(el.getBoundingClientRect().width);
              });
              wrap.setAttribute('data-sized', '');
              resize();
            }
            const base = widths[c],
              start = e.clientX;
            grip.onpointermove = (ev) => {
              widths[c] = clamp(base + ev.clientX - start);
              resize();
            };
            grip.onlostpointercapture = () => {
              grip.onpointermove = null;
              writeLocal(this.key, widths);
              view.requestMeasure();
            };
          };
          cell.append(grip);
        }
        tableRow.append(cell);
      });
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

// 多行替换必须通过状态字段提供，避免在可视区测量后改变编辑器高度。
export function liveTables(file: string) {
  function tables(state: EditorState) {
    const ranges: Range<Decoration>[] = [];
    const seen = new Map<string, number>();
    syntaxTree(state).iterate({
      enter(node) {
        if (node.name !== 'Table' || node.node.parent?.name !== 'Document') return;
        const { doc } = state,
          first = doc.lineAt(node.from),
          last = doc.lineAt(node.to);
        const header = first.text;
        const order = seen.get(header) ?? 0;
        seen.set(header, order + 1);
        if (state.selection.ranges.some((r) => r.from < last.to && r.to > first.from)) return false;
        const rows = readTable(doc, first.number, last.number);
        if (!rows) return false;
        const key = 'table-width:' + JSON.stringify([file, header, order]);
        const widget = new TableWidget(first.number, rows, key, doc.sliceString(first.from, last.to));
        ranges.push(Decoration.replace({ block: true, widget }).range(first.from, last.to));
        return false;
      },
    });
    return Decoration.set(ranges, true);
  }
  return StateField.define<DecorationSet>({
    create: tables,
    update: (set, tr) =>
      tr.docChanged || tr.selection || syntaxTree(tr.startState) !== syntaxTree(tr.state) ? tables(tr.state) : set,
    provide: (field) => EditorView.decorations.from(field),
  });
}

function renderCell(el: HTMLElement, text: string, depth = 0) {
  if (depth >= 10) {
    el.append(text);
    return;
  }
  const tags: Record<string, string> = {
    '**': 'strong',
    __: 'strong',
    '*': 'em',
    _: 'em',
    '~~': 'del',
    '==': 'mark',
    '\x60': 'code',
  };
  let offset = 0;
  for (const hit of text.matchAll(
    /(\x60|\*\*|__|~~|==|\*|_)(.+?)\1|<(u|sup|sub|kbd|mark)>(.+?)<\/\3>|<br\s*\/?>/gi,
  )) {
    el.append(text.slice(offset, hit.index));
    const tag = tags[hit[1]] ?? hit[3]?.toLowerCase() ?? 'br';
    const child = el.ownerDocument.createElement(tag);
    if (tag === 'code') child.textContent = hit[2];
    else if (tag !== 'br') renderCell(child, hit[2] ?? hit[4], depth + 1);
    el.append(child);
    offset = hit.index! + hit[0].length;
  }
  el.append(text.slice(offset));
}
