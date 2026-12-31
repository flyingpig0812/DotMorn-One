import { tr, uiLabel } from '../../../i18n/index.ts';
import { displayLocale } from '../../../i18n/format.ts';

import { isolateHistory } from '@codemirror/commands';
import { writeLocal } from '../../lib/local.ts';
import { jsonLayout } from '../../../shared/writing.ts';
import { Text as DocText } from '@codemirror/state';
import { foldEffect, unfoldEffect, foldedRanges, syntaxTree } from '@codemirror/language';
import { StateEffect, type EditorState, type Range, type Text } from '@codemirror/state';
import { codeBody } from './code-content.ts';
import { copyText } from './markdown-tools.ts';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import {
  highlightCode,
  languageGroups,
  languageOption,
  selectableLanguage,
  subscribeHighlightLoaded,
} from './code-languages.ts';

import { displayCode, livePlan } from './layout-field.ts';

const highlightReady = StateEffect.define<null>();

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];

type Fence = {
  opening: number;
  end: number;
  tokenFrom: number;
  tokenTo: number;
  info: string;
  metadata: boolean;
};

function readFence(state: EditorState, node: SyntaxNode): Fence | null {
  const marker = node.getChild('CodeMark');
  if (!marker) return null;
  const line = state.doc.lineAt(marker.from);
  const tail = state.doc.sliceString(marker.to, line.to);
  const [prefix, value] = /^([ \t]*)(\S*)/.exec(tail)!.slice(1);
  const tokenFrom = marker.to + prefix.length;
  return {
    opening: marker.from,
    end: node.to,
    tokenFrom,
    tokenTo: tokenFrom + value.length,
    info: value,
    metadata: Boolean(tail.slice(prefix.length + value.length).trim()),
  };
}

export function selectedFence(state: EditorState) {
  const selection = state.selection.main;
  const tree = syntaxTree(state);
  const end = Math.max(selection.from, selection.to - (selection.empty ? 0 : 1));
  for (const side of [-1, 1] as const) {
    let node: SyntaxNode | null = tree.resolve(selection.from, side);
    while (node && node.name !== 'FencedCode') node = node.parent;
    if (node && selection.from >= node.from && end <= node.to) return readFence(state, node);
  }
  return null;
}

type HighlightNode = NonNullable<ReturnType<typeof highlightCode>>['children'][number];
const tokensByDocument = new WeakMap<Text, Map<string, Range<Decoration>[]>>();
const maxHighlightedLength = 24000;

function codeTokens(state: EditorState, node: SyntaxNode) {
  const fence = readFence(state, node);
  if (!fence?.info || node.to - node.from > maxHighlightedLength) return [];
  const key = node.from + ':' + node.to + ':' + fence.info;
  let cache = tokensByDocument.get(state.doc);
  if (!cache) tokensByDocument.set(state.doc, (cache = new Map()));
  const previous = cache.get(key);
  if (previous) return previous;

  let source = '';
  const chunks = node.getChildren('CodeText').map(({ from, to }) => {
    const fragment = state.doc.sliceString(from, to);
    const start = source.length;
    source += fragment;
    return { from, start, end: source.length };
  });
  const ranges: Range<Decoration>[] = [];
  let result: ReturnType<typeof highlightCode>;
  try {
    result = source ? highlightCode(fence.info, source) : null;
  } catch {
    // 用户仍可正常编辑。高亮规则不能阻止代码块显示。
    result = null;
  }

  let offset = 0;
  let chunkIndex = 0;
  const styles = new Map<string, Decoration>();
  function visit(part: HighlightNode, classes = '') {
    if (part.type === 'text') {
      const start = offset;
      offset += part.value.length;
      if (!classes) return;
      let mark = styles.get(classes);
      if (!mark) styles.set(classes, (mark = Decoration.mark({ class: classes })));
      while (chunks[chunkIndex] && chunks[chunkIndex].end <= start) chunkIndex++;
      for (let index = chunkIndex; chunks[index] && chunks[index].start < offset; index++) {
        const chunk = chunks[index];
        const from = chunk.from + Math.max(start, chunk.start) - chunk.start;
        const to = chunk.from + Math.min(offset, chunk.end) - chunk.start;
        if (to > from) ranges.push(mark.range(from, to));
      }
    } else if (part.type === 'element') {
      const names = part.properties.className;
      const next =
        Array.isArray(names) && names.length ? [classes, ...names].filter(Boolean).join(' ') : classes;
      for (const child of part.children) visit(child, next);
    }
  }
  if (result) {
    for (const part of result.children) visit(part);
    cache.set(key, ranges);
  }
  return ranges;
}

class CopyCode extends WidgetType {
  constructor(readonly value: string) {
    super();
  }
  private readonly locale = displayLocale();
  eq(other: CopyCode) {
    if (other.locale !== this.locale) return false;
    return this.value === other.value;
  }
  toDOM() {
    const b = document.createElement('button');
    b.className = 'code-copy';
    b.textContent = tr('editor.copyCode');
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => void copyText(b, this.value);
    return b;
  }
}

function highlightVisible(view: EditorView, wrapped = new Map<number, boolean>()) {
  const ranges: Range<Decoration>[] = [];
  const seen = new Set<number>();
  const tree = syntaxTree(view.state);
  for (const range of view.visibleRanges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter(node) {
        const indented = node.name === 'CodeBlock';
        if (!indented && node.name !== 'FencedCode') return;
        if (!displayCode(view.state.facet(livePlan), node.name, node.from)) return false;
        if (!seen.has(node.from)) {
          seen.add(node.from);
          const { doc } = view.state;
          const marks = node.node.getChildren('CodeMark');
          const start = doc.lineAt(node.from);
          const end = marks.length > 1 ? doc.lineAt(marks.at(-1)!.from).from - 1 : node.to;
          const value = codeBody(node.node, (a, b) => view.state.sliceDoc(a, b));
          ranges.push(Decoration.widget({ widget: new CopyCode(value), side: -1 }).range(start.from));
          const wrap = wrapped.get(start.from);
          const opening = start.number - Number(indented);
          const first = Math.max(opening + 1, doc.lineAt(range.from).number);
          const last = Math.min(doc.lineAt(range.to).number, doc.lineAt(Math.max(start.from, end)).number);
          for (let line = first; line <= last; line++)
            ranges.push(
              Decoration.line({
                attributes: {
                  class: 'block-line ' + (wrap === undefined ? '' : wrap ? 'soft' : 'hard'),
                  'data-code-line': String(line - opening),
                },
              }).range(doc.line(line).from),
            );
          ranges.push(...codeTokens(view.state, node.node));
        }
        return false;
      },
    });
  }
  return Decoration.set(ranges, true);
}

export const codeTools = () =>
  ViewPlugin.fromClass(
    class {
      declarations: DecorationSet;
      private readonly select: HTMLSelectElement;
      private readonly custom: HTMLOptionElement;
      private fence: Fence | null = null;
      private readonly unsubscribe: () => void;

      private bar: HTMLDivElement;
      private wrap = new Map<number, boolean>();
      private job?: AbortController;
      private msg: HTMLOutputElement;
      private action = (e: Event) => void this.run((e as CustomEvent).detail);
      private async run(id: string) {
        const v = this.view,
          s = v.state,
          f = selectedFence(s);
        if (!f) return;
        const a = s.doc.lineAt(f.opening),
          b = s.doc.lineAt(f.end),
          sel = s.selection.main;
        const from = a.to + 1,
          to = b.from - 1;
        this.msg.value = '';
        if (id === 'stop') {
          this.job?.abort();
          return;
        }
        if (id === 'expand') {
          v.dom.dispatchEvent(new CustomEvent('write-tool', { detail: 'focus' }));
          v.dispatch({ effects: EditorView.scrollIntoView(a.from, { y: 'start' }) });
          return;
        }
        if (id === 'wrap') {
          this.wrap.set(a.from, !(this.wrap.get(a.from) ?? v.lineWrapping));
          v.dispatch({ effects: highlightReady.of(null) });
          return;
        }
        if (!/^\s*(?:\x60{3,}|~{3,})\s*$/.test(b.text) || from > to) {
          this.msg.value = uiLabel('请补全代码围栏');
          return;
        }
        if (id === 'fold') {
          let folded = false;
          foldedRanges(s).between(a.to, b.from, (p) => {
            if (p === a.to) folded = true;
          });
          v.dispatch({
            selection: { anchor: a.to },
            effects: (folded ? unfoldEffect : foldEffect).of({ from: a.to, to: b.to }),
          });
          v.focus();
          return;
        }
        if (s.readOnly) return;
        const start = sel.empty ? from : sel.from,
          end = sel.empty ? to : sel.to;
        if (start < from || end > to || !/^\s*$/.test(a.text.slice(0, f.opening - a.from))) {
          this.msg.value = uiLabel('请选择完整的代码正文');
          return;
        }
        const input = s.doc.sliceString(start, end);
        try {
          this.job?.abort();
          const controller = (this.job = new AbortController());
          const language = f.info.toLowerCase();
          this.msg.value = uiLabel('正在排版…');
          const out =
            language === 'json'
              ? jsonLayout(input, id === 'compact')
              : await (await import('./sql-client.ts')).default(input, language, controller.signal);
          if (
            v.state.doc !== s.doc ||
            !v.state.selection.eq(s.selection) ||
            v.state.readOnly ||
            !v.dom.isConnected ||
            controller.signal.aborted
          )
            throw Error('内容或选区已变化，请重试');
          if (out !== input)
            v.dispatch({
              changes: { from: start, to: end, insert: DocText.of(out.split('\n')) },
              userEvent: 'input.format',
              annotations: isolateHistory.of('full'),
            });
          this.msg.value = '';
          v.focus();
        } catch (e) {
          this.msg.value = uiLabel((e as Error).message);
        }
      }

      constructor(private readonly view: EditorView) {
        this.declarations = highlightVisible(view);
        this.unsubscribe = subscribeHighlightLoaded(() => {
          tokensByDocument.delete(this.view.state.doc);
          this.view.dispatch({ effects: highlightReady.of(null) });
        });
        this.select = document.createElement('select');
        this.select.className = 'editor-code-language';
        this.select.setAttribute('aria-label', tr('editor.codeLanguage'));
        this.select.title = tr('editor.changeCodeBlockLanguage');
        this.select.hidden = true;
        this.custom = document.createElement('option');
        this.custom.value = 'custom:';
        this.custom.disabled = true;
        this.custom.hidden = true;
        this.select.append(this.custom);
        for (const group of languageGroups) {
          const groupElement = document.createElement('optgroup');
          groupElement.label = uiLabel(group.label);
          for (const language of group.options) {
            const option = document.createElement('option');
            option.value = language.value;
            option.textContent = uiLabel(language.label);
            groupElement.append(option);
          }
          this.select.append(groupElement);
        }
        this.select.addEventListener('change', this.changeLanguage);
        this.select.addEventListener('keydown', this.onKeyDown);
        const owner = view.dom.ownerDocument;
        this.bar = owner.createElement('div');
        this.bar.className = 'code-actions';
        this.bar.hidden = true;
        this.msg = owner.createElement('output');
        const more = owner.createElement('select');
        more.ariaLabel = tr('editor.moreCodeActions');
        more.append(new Option(tr('editor.more'), ''));
        for (const [key, name] of [
          ['format', '格式化'],
          ['wrap', '折行'],
          ['fold', '折叠 / 展开'],
          ['expand', '展开编辑'],
          ['compact', '压缩 JSON'],
          ['stop', '停止排版'],
        ]) {
          if (['format', 'wrap', 'fold', 'expand'].includes(key)) {
            const btn = owner.createElement('button');
            btn.textContent = uiLabel(name);
            btn.dataset.op = key;
            btn.onmousedown = (e) => e.preventDefault();
            btn.onclick = () => void this.run(key);
            this.bar.append(btn);
          }
          more.append(new Option(uiLabel(name), key));
        }
        more.onchange = () => {
          void this.run(more.value);
          more.value = '';
        };
        this.bar.prepend(this.select);
        this.bar.append(more, this.msg);
        this.view.dom.append(this.bar);
        this.view.dom.addEventListener('code-action', this.action);
        this.updateSelection();
      }

      private onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          this.view.focus();
        }
      };

      private changeLanguage = () => {
        const value = this.select.value;
        const fence = selectedFence(this.view.state);
        if (
          !fence ||
          !this.fence ||
          this.fence.opening !== fence.opening ||
          this.view.state.readOnly ||
          !selectableLanguage(value)
        )
          return;
        // 有其他代码块参数时填入 text，防止参数被误当成语言标记。
        writeLocal('recentCode', value);
        const insert = value || (fence.metadata ? 'text' : '');
        this.view.dispatch({
          changes: { from: fence.tokenFrom, to: fence.tokenTo, insert },
          userEvent: 'input.format',
          annotations: isolateHistory.of('full'),
        });
        this.view.focus();
      };

      private updateSelection() {
        this.msg.value = '';
        this.fence = selectedFence(this.view.state);
        this.select.disabled = this.view.state.readOnly;
        if (this.fence) {
          const choice = languageOption(this.fence.info);
          this.custom.hidden = choice !== undefined;
          this.custom.textContent =
            choice === undefined ? tr('interfaceText.customLanguage', { name: this.fence.info }) : '';
          this.select.value = choice ?? this.custom.value;
        }
        this.placeSelector();
      }

      private placeSelector() {
        const fence = this.fence;
        if (!fence) {
          this.bar.hidden = this.select.hidden = true;
          return;
        }
        this.view.requestMeasure({
          key: this,
          read(view) {
            const editor = view.dom.getBoundingClientRect();
            const viewport = view.scrollDOM.getBoundingClientRect();
            const content = view.contentDOM.getBoundingClientRect();
            if (!viewport.height || !content.width) return null;
            const line = view.lineBlockAt(fence.opening);
            const min = viewport.top - editor.top + 1;
            const max = viewport.bottom - editor.top - 27;
            const blockTop = view.documentTop + line.top;
            const blockBottom = view.documentTop + view.lineBlockAt(fence.end).bottom;
            if (blockTop >= viewport.bottom || blockBottom <= viewport.top) return null;
            const lineTop = blockTop - editor.top + 1;
            const right = editor.right - Math.min(viewport.right, content.right) + 10;
            return { top: Math.min(Math.max(lineTop, min), max), right: Math.max(8, right) };
          },
          write: (position) => {
            if (this.fence !== fence) return;
            this.bar.hidden = this.select.hidden = !position;
            if (position) {
              this.bar.style.top = position.top + 'px';
              this.bar.style.right = position.right + 68 + 'px';
            }
          },
        });
      }

      update(update: ViewUpdate) {
        const treeChanged =
          syntaxTree(update.startState) !== syntaxTree(update.state) ||
          update.startState.facet(livePlan) !== update.state.facet(livePlan);
        const reloaded = update.transactions.some((tr) =>
          tr.effects.some((effect) => effect.is(highlightReady)),
        );
        if (update.docChanged || treeChanged || update.viewportChanged || reloaded) {
          if (update.docChanged) {
            const next = new Map<number, boolean>();
            this.wrap.forEach((value, p) => next.set(update.changes.mapPos(p, 1), value));
            this.wrap = next;
          }
          this.declarations = highlightVisible(update.view, this.wrap);
        }
        if (
          update.selectionSet ||
          update.docChanged ||
          treeChanged ||
          update.startState.readOnly !== update.state.readOnly
        ) {
          this.updateSelection();
        } else if (update.geometryChanged || update.viewportChanged) this.placeSelector();
      }

      destroy() {
        this.unsubscribe();
        this.job?.abort();
        this.view.dom.removeEventListener('code-action', this.action);
        this.bar.remove();
      }
    },
    { decorations: (plugin) => plugin.declarations },
  );
