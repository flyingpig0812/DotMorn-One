import { Facet, RangeSet, StateEffect, StateField } from '@codemirror/state';
import type { EditorState, ChangeDesc } from '@codemirror/state';
import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { TreeFragment, type ChangedRange, type Tree } from '@lezer/common';
import { BlockWrapper, Decoration, EditorView, GutterMarker, gutterLineClass } from '@codemirror/view';
import { analyzeLayout } from './markdown-layout.ts';
import type { LayoutOptions } from './picture-format.ts';
import type { SourceSpan } from '../../../shared/md-mask.ts';
import { displaySource } from './markdown-projection.ts';

import { definitions } from './markdown-inline.ts';

export const livePlan = Facet.define<LivePlan, LivePlan | undefined>({
  combine: (values) => values[0],
});

// A source parser can see an indented code block where the display projection
// has restored a list following an image. Don't attach code tools to list items.
export function displayCode(plan: LivePlan | undefined, name: string, from: number) {
  if (!plan) return name === 'FencedCode';
  if (!plan.tree) return true;
  for (let node = plan.tree.resolve(plan.previewAt(from), 1); ; ) {
    if (node.name === name) return true;
    if (!node.parent) return false;
    node = node.parent;
  }
}

// A collapsed gap can be shorter than one digit. Leave the active line number visible.
const gapMarker = new (class extends GutterMarker {
  elementClass = 'dt-gap-number';
})();

// A side image can grow or shrink while its paired paragraph wraps in the other direction.
// Express reserved space as a line decoration so CM also measures its gutter.
export const pictureMeasured = StateEffect.define<{ at: number; reserve: string; size: string }>();
const imageGeometry = StateField.define({
  create: () => Decoration.none,
  update(previous, tr) {
    let next = previous.map(tr.changes);
    for (const effect of tr.effects)
      if (effect.is(pictureMeasured)) {
        const { at, reserve, size } = effect.value;
        const row = Decoration.line({
          attributes: {
            'data-image-size': size,
            style: '--image-reserve:' + reserve,
          },
        });
        next = next.update({
          filterFrom: at,
          filterTo: at,
          filter: (from) => from !== at,
          add: [row.range(at)],
        });
      }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export type LivePlan = ReturnType<typeof analyzeLayout> & {
  hidden: SourceSpan[];
  visible: string;
  refs: ReturnType<typeof definitions>;
};

/** Calculate associations on a document change, never on a scroll, caret move or image load. */
export function layoutField(options: LayoutOptions & { comments?: boolean; callout?: boolean }) {
  function build(state: EditorState, old?: Tree, changes?: ChangeDesc) {
    const raw = state.doc.toString();
    const { hidden, visible, pipes } = displaySource(raw, options);
    const source = pipes.text;
    let original: Tree | undefined, projected: Tree | undefined;
    const originalTree = () => {
      if (original) return original;
      // Mask offsets remain aligned. Never reuse a pre-edit fragment across comment boundaries.
      if (raw !== source) return (projected ??= markdownLanguage.parser.parse(source));
      // The built-in Markdown parser usually finished during the editor update.
      // If it is still parsing, reuse unaffected blocks from the previous document.
      if (syntaxTreeAvailable(state, state.doc.length)) {
        original = syntaxTree(state);
        return original;
      }
      const edits: ChangedRange[] = [];
      changes?.iterChangedRanges((fromA, toA, fromB, toB) => edits.push({ fromA, toA, fromB, toB }));
      const fragments = old ? TreeFragment.applyChanges(TreeFragment.addTree(old), edits) : [];
      original = markdownLanguage.parser.parse(source, fragments);
      return original;
    };
    const layout = analyzeLayout(source, options, originalTree);
    const needsBlocks =
      raw !== source || source.includes(']:') || /(?:^|\n)[ \t]*(?:(?:[-+*]|\d+[.)])\s+)*>/.test(source);
    const tree = layout.tree ?? (needsBlocks ? originalTree() : syntaxTree(state));
    const plan = {
      ...layout,
      tree: needsBlocks ? tree : layout.tree,
      hidden,
      visible,
      refs: definitions(layout.text, tree),
      sourceAt: (at: number) => pipes.sourceAt(layout.sourceAt(at)),
      previewAt: (at: number) => layout.previewAt(pipes.previewAt(at)),
    };
    const gaps = [];
    for (const match of visible.matchAll(/^[ \t]*(?:>[ \t]*)*$/gm)) {
      if (match.index > 0 && match.index < visible.length) gaps.push(gapMarker.range(match.index));
    }
    const wrappers: ReturnType<BlockWrapper['range']>[] = [];
    if (source.includes('>'))
      tree.iterate({
        enter(node) {
          if (node.name !== 'Blockquote') return;
          const start = state.doc.lineAt(plan.sourceAt(node.from));
          const end = state.doc.lineAt(plan.sourceAt(node.to));
          if (options.callout && /^> *\[!\w+\]/.test(start.text)) return;
          wrappers.push(
            BlockWrapper.create({ tagName: 'div', attributes: { class: 'dt-live-quote' } }).range(
              start.from,
              end.to,
            ),
          );
        },
      });
    for (const { pair } of plan.pictures.values()) {
      if (!pair) continue;
      gaps.push(gapMarker.range(state.doc.line(pair.end).from));
      const block = BlockWrapper.create({
        tagName: 'div',
        attributes: {
          class: 'dt-live-pair ' + pair.side + (pair.auto ? ' dt-pair-auto' : ''),
          style: '--picture-share:' + pair.share + '%',
        },
      });
      wrappers.push(block.range(state.doc.line(pair.start).from, state.doc.line(pair.end).to));
    }
    return { plan, original, gaps: RangeSet.of(gaps, true), wrappers: BlockWrapper.set(wrappers, true) };
  }
  return StateField.define<ReturnType<typeof build>>({
    create: build,
    update: (value, tr) => (tr.docChanged ? build(tr.state, value.original, tr.changes) : value),
    provide: (field) => [
      imageGeometry,
      livePlan.from(field, (value) => value.plan),
      EditorView.blockWrappers.from(field, (value) => value.wrappers),
      gutterLineClass.from(field, (value) => value.gaps),
    ],
  });
}
