import { tr } from '../../../i18n/index.ts';
import { displayLocale } from '../../../i18n/format.ts';

import { group as assetGroup, viewer } from '../../../shared/attachment-formats.ts';
import { entityText } from './markdown-clipboard.ts';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Embedded, settings as assetOptions } from '../attachments/attachment-ui.tsx';
import type { Options } from './MarkdownSettings.tsx';
import { ImageWidget, type ImageLoader, type PictureEdit } from './live-picture.ts';
import { layoutField } from './layout-field.ts';
import { inlineSpans, initial, literalText, protectedInline, referenceFor } from './markdown-inline.ts';
import { escapedAt } from '../../../shared/md-mask.ts';
import { liveTables } from './live-tables.ts';
import { readPicture } from './picture-format.ts';
import { syntaxTree } from '@codemirror/language';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import type { Range } from '@codemirror/state';

class AssetWidget extends WidgetType {
  root?: Root;
  constructor(
    readonly key: string,
    readonly target: string,
    readonly wiki: boolean,
    readonly open: (kind: string, value: string) => void,
  ) {
    super();
  }
  private readonly locale = displayLocale();
  eq(other: AssetWidget) {
    if (other.locale !== this.locale) return false;
    return other.key === this.key && other.target === this.target && other.wiki === this.wiki;
  }
  toDOM(view: EditorView) {
    const el = view.dom.ownerDocument.createElement('span');
    const [root, note] = JSON.parse(this.key);
    this.root = createRoot(el);
    this.root.render(
      createElement(Embedded, {
        root,
        note,
        href: this.target,
        wiki: this.wiki,
        open: (href) => this.open('markdown', href),
      }),
    );
    return el;
  }
  destroy() {
    const r = this.root;
    queueMicrotask(() => r?.unmount());
  }
}
class SymbolWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly entity = false,
  ) {
    super();
  }
  eq(other: SymbolWidget) {
    return this.text === other.text && this.entity === other.entity;
  }
  toDOM() {
    const span = document.createElement('span');
    span.textContent = this.text;
    if (!this.entity) {
      span.className = 'cm-live-symbol';
      span.setAttribute('aria-hidden', 'true');
    }
    return span;
  }
}

class TaskWidget extends WidgetType {
  constructor(
    readonly position: number,
    readonly checked: boolean,
  ) {
    super();
  }
  private readonly locale = displayLocale();
  eq(other: TaskWidget) {
    if (other.locale !== this.locale) return false;
    return this.position === other.position && this.checked === other.checked;
  }
  toDOM(view: EditorView) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'cm-live-task';
    checkbox.checked = this.checked;
    checkbox.setAttribute('aria-label', this.checked ? tr('editor.markIncomplete') : tr('editor.completeTask'));
    checkbox.addEventListener('pointerdown', (event) => event.stopPropagation());
    checkbox.addEventListener('mousedown', (event) => event.preventDefault());
    checkbox.addEventListener('change', () => {
      const marker = view.state.sliceDoc(this.position, this.position + 3);
      if (view.state.readOnly || !/^\[[ xX]\]$/.test(marker)) {
        checkbox.checked = this.checked;
        return;
      }
      view.dispatch({
        changes: { from: this.position + 1, to: this.position + 2, insert: checkbox.checked ? 'x' : ' ' },
        userEvent: 'input.task',
      });
    });
    return checkbox;
  }
}

const hidden = Decoration.replace({});
const emphasis = Decoration.mark({ class: 'cm-live-emphasis' });
const strong = Decoration.mark({ class: 'cm-live-strong' });
const strike = Decoration.mark({ class: 'cm-live-strike' });
const inlineCode = Decoration.mark({ class: 'cm-live-inline-code' });
const bullets = ['•', '◦', '▪'].map((label) => Decoration.replace({ widget: new SymbolWidget(label) }));
class FormulaWidget extends WidgetType {
  constructor(readonly source: string) {
    super();
  }
  eq(other: FormulaWidget) {
    return this.source === other.source;
  }
  toDOM(view: EditorView) {
    const span = view.dom.ownerDocument.createElement('span');
    span.className = 'dt-live-math';
    span.textContent = '$' + this.source + '$';
    void import('./math-render.ts')
      .then((m) => {
        if (span.isConnected) {
          m.renderInline(span, this.source);
          view.requestMeasure();
        }
      })
      .catch(() => {
        /* Leave the editable literal visible when math is unavailable. */
      });
    return span;
  }
}
const lineBreak = Decoration.replace({
  widget: new (class extends WidgetType {
    toDOM() {
      const span = document.createElement('span');
      span.className = 'dt-inline-break';
      return span;
    }
  })(),
});
const markerNames = new Set(['EmphasisMark', 'StrikethroughMark', 'HeaderMark']);
const rule = Decoration.line({ attributes: { class: 'cm-live-rule' } });

function decorate(
  view: EditorView,
  loadImage: ImageLoader,
  o: Options,
  plan: import('./layout-field.ts').LivePlan,
  editPicture: (edit: PictureEdit) => void,
  tableKey: string,
  openLink: (kind: string, value: string) => void,
): DecorationSet {
  const root = tableKey.startsWith('[') ? JSON.parse(tableKey)[0] : null;
  const prefs = root ? assetOptions(root) : null;
  const state = view.state;
  const syntax = plan.tree ?? syntaxTree(state);
  const { sourceAt, previewAt } = plan;
  const span = (value: { from: number; to: number }) => ({
    from: sourceAt(value.from),
    to: sourceAt(value.to),
  });
  const ranges: Range<Decoration>[] = [];
  const keys = new Set<string>();

  function editLine(position: number) {
    const line = state.doc.lineAt(position);
    return state.selection.ranges.some(
      (selection) =>
        (view.hasFocus || !selection.empty) && selection.from <= line.to && selection.to >= line.from,
    );
  }

  function add(decoration: Decoration, from: number, to = from, kind = 'style') {
    const key = kind + ':' + from + ':' + to;
    if (keys.has(key)) return;
    keys.add(key);
    ranges.push(decoration.range(from, to));
  }

  function hide(from: number, to: number) {
    if (to > from && state.doc.lineAt(from).number === state.doc.lineAt(to).number && !editLine(from)) {
      add(hidden, from, to, 'hidden');
    }
  }

  function markLink(from: number, to: number, target: string, kind: 'wiki' | 'markdown') {
    if (to <= from) return;
    add(
      Decoration.mark({
        class: 'cm-live-link',
        attributes: {
          'data-note-link': target,
          'data-link-kind': kind,
          title: tr('editor.ctrlClickToOpenLink'),
        },
      }),
      from,
      to,
      'link',
    );
  }

  for (const visible of view.visibleRanges) {
    for (let i = state.doc.lineAt(visible.from).number; i <= state.doc.lineAt(visible.to).number; i++) {
      const line = state.doc.line(i);
      if (editLine(line.from)) continue;
      const at = previewAt(line.from);
      const content = plan.visible.slice(line.from, line.to);
      const safe = (pos: number) => !protectedInline(syntax, previewAt(line.from + pos));
      for (const range of plan.hidden) {
        if (range.from > line.to) break;
        if (range.to > line.from) hide(Math.max(line.from, range.from), Math.min(line.to, range.to));
      }
      if (/^\s*(?:>\s*)*$/.test(content) && (i > 1 || line.length)) {
        let node = syntax.resolve(at);
        while (node.parent && !/^(?:CodeBlock|FencedCode|Table)$/.test(node.name)) node = node.parent;
        if (!/^(?:CodeBlock|FencedCode|Table)$/.test(node.name)) {
          const compact =
            !!(line.length && !content.trim()) ||
            i === state.doc.lines ||
            (i < state.doc.lines && /^(\s*>\s*)*$/.test(state.doc.line(i + 1).text)) ||
            (content.includes('>') && (i === state.doc.lines || !/^\s*>/.test(state.doc.line(i + 1).text)));
          add(
            Decoration.line({ class: 'dt-md-gap' + (compact ? ' dt-md-compact' : '') }),
            line.from,
            line.from,
            'gap',
          );
        }
      }
      const raw = content;
      for (const item of inlineSpans(raw, o, (pos) => !safe(pos))) {
        const start = line.from + item.from,
          end = line.from + item.to;
        if (item.tag === 'math') {
          add(
            Decoration.replace({ widget: new FormulaWidget(raw.slice(item.from + 1, item.to - 1)) }),
            start,
            end,
            'math',
          );
        } else if (item.tag === 'mention') {
          const name = raw.slice(item.from + 1, item.to);
          hide(start, start + 1);
          const attrs: Record<string, string> = { title: '@' + name, 'aria-label': '@' + name };
          if (o.mentionAvatars) attrs['data-initial'] = initial(name);
          add(Decoration.mark({ class: 'dt-mention', attributes: attrs }), start + 1, end, 'mention');
        } else {
          hide(start, start + item.width);
          hide(end - item.width, end);
          add(Decoration.mark({ tagName: item.tag }), start + item.width, end - item.width, item.tag);
        }
      }
      if (o.html)
        for (const hit of raw.matchAll(/<(u|mark|sup|sub|kbd)>(.+?)<\/\1>/gi)) {
          if (!safe(hit.index!) || escapedAt(raw, hit.index!)) continue;
          const start = line.from + hit.index!,
            end = start + hit[0].length,
            tag = hit[1].toLowerCase(),
            width = tag.length + 2;
          hide(start, start + width);
          hide(end - width - 1, end);
          add(Decoration.mark({ tagName: tag }), start + width, end - width - 1, tag);
        }
    }
    syntax.iterate({
      from: previewAt(visible.from),
      to: previewAt(visible.to),
      enter(node) {
        const { name } = node;
        const { from, to } = span(node);
        if (name === 'Escape' || name === 'HardBreak') {
          if (state.sliceDoc(from, from + 1) === '\\') hide(from, from + 1);
          return;
        }
        if (name === 'HTMLTag' && o.html && !editLine(from) && /^<br\s*\/?>$/i.test(state.sliceDoc(from, to))) {
          add(lineBreak, from, to, 'break');
          return;
        }
        if (name === 'LinkReference') {
          const line = state.doc.lineAt(from);
          if (!editLine(from)) {
            const foot = /^\s*\[\^([^\]]+)\]:/.exec(line.text);
            if (foot) {
              hide(from + 1, from + 2);
              add(Decoration.line({ class: 'dt-md-footnote' }), line.from, line.from, 'foot');
            } else
              for (let i = line.number; i <= state.doc.lineAt(to).number; i++) {
                const row = state.doc.line(i);
                hide(row.from, row.to);
                if (!editLine(row.from))
                  add(Decoration.line({ class: 'dt-md-gap dt-md-compact' }), row.from, row.from, 'reference');
              }
          }
          return false;
        }
        if (
          name === 'URL' &&
          /^(?:Paragraph|Task|TableCell|Emphasis|StrongEmphasis|ATXHeading\d)$/.test(
            node.node.parent?.name || '',
          )
        ) {
          const href = state.sliceDoc(from, to);
          markLink(
            from,
            to,
            /^www\./i.test(href)
              ? 'https://' + href
              : href.includes('@') && !href.includes('://')
                ? 'mailto:' + href
                : href,
            'markdown',
          );
          return false;
        }
        // 只显示解析出的实体文本，不解释为 HTML，也不改动文档。
        if (name === 'Entity') {
          const editing =
            view.hasFocus && state.selection.ranges.some((r) => r.empty && from < r.head && r.head < to);
          const raw = state.sliceDoc(from, to),
            text = entityText(raw);
          if (!editing && text !== raw)
            add(Decoration.replace({ widget: new SymbolWidget(text, true) }), from, to, 'entity');
          return;
        }
        const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(name);
        if (heading) {
          const line = state.doc.lineAt(from);
          add(
            Decoration.line({
              attributes: { class: 'cm-live-h' + heading[1], 'data-md-line': String(line.number) },
            }),
            line.from,
            line.from,
            'heading',
          );
          return;
        }
        if (markerNames.has(name)) {
          const line = state.doc.lineAt(from);
          if (name === 'HeaderMark' && /^(?:\s*>\s*)*\s*$/.test(line.text.slice(0, from - line.from))) {
            const spaces = /^[ \t]+/.exec(state.sliceDoc(to, line.to))?.[0].length ?? 0;
            hide(from, to + spaces);
          } else hide(from, to);
          return;
        }
        if (name === 'StrongEmphasis') {
          add(strong, from, to, 'strong');
          return;
        }
        if (name === 'Emphasis') {
          add(emphasis, from, to, 'emphasis');
          return;
        }
        if (name === 'Strikethrough') {
          add(strike, from, to, 'strike');
          return;
        }
        if (name === 'CodeMark' && node.node.parent?.name === 'InlineCode') {
          hide(from, to);
          return;
        }
        if (name === 'InlineCode') {
          const markers = node.node.getChildren('CodeMark').map(span);
          if (markers.length === 2 && markers[0].to < markers[1].from) {
            add(inlineCode, markers[0].to, markers[1].from, 'inline-code');
          }
          return;
        }
        if (name === 'FencedCode' || name === 'CodeBlock') {
          const first = state.doc.lineAt(Math.max(visible.from, from)).number;
          const last = state.doc.lineAt(Math.min(visible.to, to)).number;
          for (let lineNumber = first; lineNumber <= last; lineNumber++) {
            const line = state.doc.line(lineNumber);
            add(
              Decoration.line({ attributes: { class: 'cm-live-code-block' } }),
              line.from,
              line.from,
              'code-block',
            );
          }
          for (const quote of node.node.getChildren('QuoteMark').map(span)) {
            hide(quote.from, quote.to + Number(state.sliceDoc(quote.to, quote.to + 1) === ' '));
          }
          if (name === 'FencedCode') {
            for (const marker of node.node.getChildren('CodeMark').map(span))
              hide(marker.from, state.doc.lineAt(marker.from).to);
          }
          return false;
        }
        if (name === 'HorizontalRule') {
          if (!editLine(from)) {
            const line = state.doc.lineAt(from);
            add(rule, line.from, line.from, 'rule');
            hide(from, to);
          }
          return false;
        }
        if (name === 'ListMark' && !editLine(from)) {
          const task = node.node.parent?.getChild('Task')?.getChild('TaskMarker');
          if (task && state.doc.lineAt(from).number === state.doc.lineAt(sourceAt(task.from)).number)
            hide(from, sourceAt(task.from));
          else if (/^[-+*]$/.test(state.sliceDoc(from, to))) {
            let depth = 0;
            for (let n = node.node.parent; n; n = n.parent) if (n.name === 'ListItem') depth++;
            const line = state.doc.lineAt(from);
            const prefix = line.text.slice(0, from - line.from);
            if (/^(?:\s*>\s*)*\s*$/.test(prefix)) {
              hide(line.from + (prefix.lastIndexOf('>') + 1), from);
              const indent = Math.max(0, depth - 1) * 1.55;
              add(
                Decoration.line({
                  attributes: { class: 'dt-md-item', style: '--list-indent:' + indent + 'em' },
                }),
                line.from,
                line.from,
                'list-indent',
              );
            }
            add(bullets[o.listLevels ? Math.min(2, Math.max(depth - 1, 0)) : 0], from, to, 'bullet');
          }
          return;
        }
        if (name === 'TaskMarker' && !editLine(from) && /^\[[ xX]\]$/.test(state.sliceDoc(from, to))) {
          add(
            Decoration.replace({ widget: new TaskWidget(from, state.sliceDoc(from + 1, from + 2) !== ' ') }),
            from,
            to,
            'task',
          );
          return;
        }
        if (name === 'QuoteMark' && !editLine(from)) {
          hide(from, to + Number(state.sliceDoc(to, to + 1) === ' '));
          return;
        }
        if (
          name === 'Image' &&
          !editLine(from) &&
          state.doc.lineAt(from).number === state.doc.lineAt(to).number
        ) {
          const url = node.node.getChild('URL');
          const markers = node.node.getChildren('LinkMark').map(span);
          const ref = referenceFor(node.node, plan.text, plan.refs);
          if ((url || ref) && markers.length >= 2) {
            const target = url
              ? literalText(state.sliceDoc(sourceAt(url.from), sourceAt(url.to)).replace(/^<|>$/g, ''))
              : ref!.href;
            if (!/^[/#?]|^[a-z][a-z\d+.-]*:/iu.test(target)) {
              if (prefs && assetGroup(target) && (viewer(target) !== 'image' || !prefs.images)) {
                add(
                  Decoration.replace({ widget: new AssetWidget(tableKey, target, false, openLink) }),
                  from,
                  to,
                  'attachment',
                );
                return false;
              }
              const alt = literalText(state.sliceDoc(markers[0].to, markers[1].from));
              const line = state.doc.lineAt(from);
              const { raw: tag } = readPicture(state.sliceDoc(to, line.to));
              const titleNode = node.node.getChild('LinkTitle');
              const title = titleNode
                ? literalText(state.sliceDoc(sourceAt(titleNode.from) + 1, sourceAt(titleNode.to) - 1))
                : ref?.title;
              const block = plan.pictures.get(line.number);
              if (block) {
                hide(line.from, from);
                add(Decoration.line({ class: 'dt-md-picture-line' }), line.from, line.from, 'picture-row');
              }
              add(
                Decoration.replace({
                  widget: new ImageWidget(
                    target,
                    alt,
                    loadImage,
                    to,
                    tag,
                    title ?? undefined,
                    o,
                    !!block?.canPair,
                    editPicture,
                  ),
                }),
                from,
                to + tag.length,
                'image',
              );
            }
          }
          return false;
        }
        if (name !== 'Link' && name !== 'Autolink') return;

        // Lezer 将双中括号内层解析为普通引用链接。外侧中括号必须确实存在且未转义。
        const line = state.doc.lineAt(from);
        if (name === 'Link' && from > line.from && to < line.to) {
          const raw = state.sliceDoc(from - 1, to + 1);
          const wiki = /^\[\[([^\[\]\r\n|]+)(?:\|([^\[\]\r\n|]+))?\]\]$/.exec(raw);
          const escapes = state.sliceDoc(line.from, from - 1).match(/\\+$/)?.[0].length ?? 0;
          if (wiki && escapes % 2 === 0) {
            if (prefs && assetGroup(wiki[1]) && !editLine(from)) {
              add(
                Decoration.replace({ widget: new AssetWidget(tableKey, wiki[1], true, openLink) }),
                from - 1 - (state.sliceDoc(Math.max(0, from - 2), from - 1) === '!' ? 1 : 0),
                to + 1,
                'attachment',
              );
              return false;
            }
            const labelFrom = wiki[2] ? from + 1 + wiki[1].length + 1 : from + 1;
            hide(from - 1, labelFrom);
            markLink(labelFrom, to - 1, wiki[1].trim(), 'wiki');
            hide(to - 1, to + 1);
            return false;
          }
        }

        const url = node.node.getChild('URL');
        const markers = node.node.getChildren('LinkMark').map(span);
        const ref = referenceFor(node.node, plan.text, plan.refs);
        if (
          (!url && !ref) ||
          markers.length < 2 ||
          state.doc.lineAt(from).number !== state.doc.lineAt(to).number
        )
          return;
        if (ref?.footnote) {
          const a = markers[0].to + 1,
            b = markers[1].from;
          if (a < b && !editLine(from)) {
            hide(from, a);
            hide(b, to);
            add(
              Decoration.mark({
                tagName: 'sup',
                class: 'cm-live-link',
                attributes: {
                  'data-note-link': String(sourceAt(ref.from)),
                  'data-link-kind': 'footnote',
                  title: ref.title || '',
                },
              }),
              a,
              b,
              'footnote',
            );
          }
          return false;
        }
        const link = url
          ? literalText(state.sliceDoc(sourceAt(url.from), sourceAt(url.to)).replace(/^<|>$/g, ''))
          : ref!.href;
        if (prefs && prefs.cards && !editLine(from) && assetGroup(link) && !/^([a-z]+:|\/)/i.test(link)) {
          add(
            Decoration.replace({ widget: new AssetWidget(tableKey, link, false, openLink) }),
            from,
            to,
            'attachment',
          );
          return false;
        }
        if (name === 'Autolink' && url) {
          hide(from, sourceAt(url.from));
          markLink(sourceAt(url.from), sourceAt(url.to), link, 'markdown');
          hide(sourceAt(url.to), to);
        } else {
          hide(from, markers[0].to);
          markLink(markers[0].to, markers[1].from, link, 'markdown');
          hide(markers[1].from, to);
        }
        return;
      },
    });
  }
  return Decoration.set(ranges, true);
}

function linkAt(event: MouseEvent) {
  if (!(event.ctrlKey || event.metaKey) || !(event.target instanceof Element)) return null;
  return event.target.closest<HTMLElement>('[data-note-link]');
}

export function livePreview(
  openLink: (kind: string, value: string) => void,
  loadImage: ImageLoader,
  tableKey: string,
  o: Options,
  editPicture: (edit: PictureEdit) => void,
) {
  const layouts = layoutField(o);
  const presentation = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = decorate(
          view,
          loadImage,
          o,
          view.state.field(layouts).plan,
          editPicture,
          tableKey,
          openLink,
        );
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          update.focusChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.decorations = decorate(
            update.view,
            loadImage,
            o,
            update.state.field(layouts).plan,
            editPicture,
            tableKey,
            openLink,
          );
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );

  return [
    layouts,
    liveTables(tableKey, { o, loadImage, openLink }, (state) => state.field(layouts).plan),
    presentation,
    EditorView.domEventHandlers({
      mousedown(event) {
        if (!linkAt(event)) return false;
        event.preventDefault();
        return true;
      },
      click(event, view) {
        const link = linkAt(event);
        const value = link?.dataset.noteLink;
        if (!value) return false;
        event.preventDefault();
        if (link.dataset.linkKind === 'footnote') {
          const anchor = Number(value);
          if (Number.isSafeInteger(anchor) && anchor >= 0 && anchor <= view.state.doc.length) {
            view.dispatch({ selection: { anchor }, scrollIntoView: true });
            view.focus();
          }
          return true;
        }
        openLink(link.dataset.linkKind ?? 'markdown', value);
        return true;
      },
    }),
  ];
}
