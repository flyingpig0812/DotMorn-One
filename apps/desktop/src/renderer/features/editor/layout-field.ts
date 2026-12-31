import { RangeSet, StateEffect, StateField } from '@codemirror/state';
import type { EditorState, ChangeDesc } from '@codemirror/state';
import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { TreeFragment, type ChangedRange, type Tree } from '@lezer/common';
import { BlockWrapper, Decoration, EditorView, GutterMarker, gutterLineClass } from '@codemirror/view';
import { analyzeLayout } from './markdown-layout.ts';
import type { LayoutOptions } from './picture-format.ts';

// A collapsed gap can be shorter than one digit. Leave the active line number visible.
const gapMarker = new (class extends GutterMarker {
  elementClass = 'dt-gap-number';
})();

// The editor is at least one viewport tall. Loading a picture in a short note
// can change all following line offsets without changing the total DOM height.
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

/** Calculate associations on a document change, never on a scroll, caret move or image load. */
export function layoutField(options: LayoutOptions) {
  function build(state: EditorState, old?: Tree, changes?: ChangeDesc) {
    const source = state.doc.toString();
    let original: Tree | undefined;
    const plan = analyzeLayout(source, options, () => {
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
    });
    const gaps = [];
    for (const match of source.matchAll(/^$/gm)) {
      if (match.index > 0 && match.index < source.length) gaps.push(gapMarker.range(match.index));
    }
    const wrappers = [];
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
      EditorView.blockWrappers.from(field, (value) => value.wrappers),
      gutterLineClass.from(field, (value) => value.gaps),
    ],
  });
}
