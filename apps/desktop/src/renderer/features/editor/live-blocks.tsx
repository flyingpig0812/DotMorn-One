import { platform as hostPlatform } from '../../../platform/index.ts';
import { StateEffect, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import { createRoot, type Root } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import { wikiResolver } from '../../../shared/knowledge.ts';
import type { NoteChoice } from '../../../shared/contracts.ts';
import { maskMetadata } from '../../../shared/md-mask.ts';
import { outline } from './markdown.ts';
import { Toc } from '../knowledge/Toc.tsx';
import type { Options } from './MarkdownSettings.tsx';
const Preview = lazy(() => import('./Preview.tsx').then((m) => ({ default: m.Preview })));

export function liveBlocks(
  key: string,
  o: Options,
  choices: () => NoteChoice[],
  open: (kind: string, target: string) => void,
) {
  const [root, note] = JSON.parse(key);
  class Block extends WidgetType {
    roots = new WeakMap<HTMLElement, Root>();
    constructor(
      readonly start: number,
      readonly body: string,
      readonly items?: ReturnType<typeof outline>,
    ) {
      super();
    }
    eq(b: Block) {
      return b instanceof Block && this.body === b.body && this.start === b.start && this.items === b.items;
    }
    toDOM(view: EditorView) {
      const el = document.createElement('div');
      el.className = 'dt-live-block';
      const jump = (line: number) => {
        const anchor = view.state.doc.line(line).from;
        view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
        view.focus();
      };
      el.ondblclick = (e) => {
        if (!(e.target as Element).closest('button,a,img')) jump(view.state.doc.lineAt(this.start).number);
      };
      const renderer = createRoot(el);
      this.roots.set(el, renderer);
      renderer.render(
        this.items ? (
          <Toc items={this.items} jump={jump} />
        ) : (
          <Suspense fallback={this.body}>
            <Preview
              root={root}
              desktop={hostPlatform.desktop}
              note={note}
              text={this.body}
              resolveWiki={wikiResolver(choices())}
              openNote={(v) => open('markdown', v)}
              openWiki={(v) => open('wiki', v)}
            />
          </Suspense>
        ),
      );
      return el;
    }
    destroy(el: HTMLElement) {
      const root = this.roots.get(el);
      this.roots.delete(el);
      queueMicrotask(() => root?.unmount());
    }
  }
  function parse(state: EditorState) {
    const text = state.doc.toString(),
      blocks: { from: number; to: number; widget: Block }[] = [];
    if (!/\[toc\]|\[!|!\[\[|\$\$|mermaid|<details/i.test(text)) return blocks;
    const masked = maskMetadata(text, o.comments);
    let items: ReturnType<typeof outline> | undefined;
    for (const hit of masked.matchAll(
      /^ {0,3}((\x60|~)\2{2,})([^\n]*)\n[\s\S]*?(?:^ {0,3}\1\2*[ \t]*$|(?![\s\S]))|^\$\$[ \t]*\n[\s\S]*?^\$\$[ \t]*$|^<details(?: open)?>\s*<summary>[^<>\n]+<\/summary>\s*\n[\s\S]*?^<\/details>[ \t]*$|^> *\[!\w+\].*(?:\n>.*)*$|^!\[\[[^\n]+\]\]$|^\[toc\]$|^\[\[toc\]\]$/gim,
    )) {
      const from = hit.index!,
        to = from + hit[0].length,
        body = text.slice(from, to);
      if (!hit[0].trim()) continue;
      const toc = /^\[/.test(body);
      if (
        hit[1]
          ? !o.diagram || hit[3].trim().toLowerCase() !== 'mermaid'
          : toc
            ? !o.toc || (body.startsWith('[[') && !o.wikiToc)
            : body.startsWith('<')
              ? !o.html
              : body.startsWith('>')
                ? !o.callout
                : body.startsWith('!')
                  ? !o.embed || /\.base\b/i.test(body)
                  : !o.math
      )
        continue;
      blocks.push({ from, to, widget: new Block(from, body, toc ? (items ??= outline(text)) : undefined) });
    }
    return blocks;
  }
  const focus = StateEffect.define<boolean>();
  function build(state: EditorState, blocks: ReturnType<typeof parse>, focused = false) {
    const visible = blocks.filter(
      (b) => !state.selection.ranges.some((s) => (focused || !s.empty) && s.from <= b.to && s.to >= b.from),
    );
    return {
      blocks,
      focused,
      set: Decoration.set(
        visible.map((b) => Decoration.replace({ widget: b.widget, block: true }).range(b.from, b.to)),
      ),
    };
  }
  return [
    EditorView.focusChangeEffect.of((_, active) => focus.of(active)),
    StateField.define<ReturnType<typeof build>>({
      create: (state) => build(state, parse(state)),
      update(old, tr) {
        let focused = old.focused;
        for (const e of tr.effects) if (e.is(focus)) focused = e.value;
        if (!tr.docChanged && !tr.selection && focused === old.focused) return old;
        return build(tr.state, tr.docChanged ? parse(tr.state) : old.blocks, focused);
      },
      provide: (field) => EditorView.decorations.from(field, (v) => v.set),
    }),
  ];
}
