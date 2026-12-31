import assert from 'node:assert/strict';
import test from 'node:test';
import { history, undo } from '@codemirror/commands';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { layoutField } from '../src/renderer/features/editor/layout-field.ts';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import type { Root } from 'hast';
import remarkGfm from 'remark-gfm';
import { visit } from 'unist-util-visit';
import { analyzeLayout } from '../src/renderer/features/editor/markdown-layout.ts';
import { previewIndentation, applyIndentation } from '../src/renderer/features/editor/layout-repair.ts';
import { pictureGroups } from '../src/renderer/features/editor/picture-groups.ts';
import {
  layoutDefaults,
  normalizeLayout,
  pictureStyle,
  pictureTag,
  readPicture,
  wideImage,
} from '../src/renderer/features/editor/picture-format.ts';

const image = '![展区](<附件/路线 01.png> "场地")';
const note = [
  '# Guide 🎨',
  '- **一层**',
  '    - **东区**',
  '        - 展柜',
  '        - 两排座椅',
  image,
  '    - **北区**',
  '        - 画廊',
  '        - 展台',
  '![出口](附件/出口.webp)',
  '    - **西区**',
  '- **闭馆**',
  '![夜景](wide.jpg)',
];
const parse = (source: string) => markdownLanguage.parser.parse(source).toString();
function render(source: string) {
  const plan = analyzeLayout(source);
  const elements: string[] = [];
  const raw: string[] = [];
  function inspect() {
    return (tree: Root) => {
      visit(tree, 'element', (el) => {
        elements.push(el.tagName);
      });
      visit(tree, 'raw', (el) => {
        raw.push(el.value);
      });
    };
  }
  renderToStaticMarkup(
    createElement(ReactMarkdown, {
      children: plan.text,
      remarkPlugins: [remarkGfm],
      rehypePlugins: [[pictureGroups, plan], inspect],
    }),
  );
  return { elements, raw };
}

for (const newline of ['\n', '\r\n']) {
  test('Detached images bridge two lists without losing source offsets ' + JSON.stringify(newline), () => {
    const source = note.join(newline.repeat(2)) + newline;
    const fixed =
      note.map((line, i) => ([5, 9].includes(i) ? '      ' + line : line)).join(newline.repeat(2)) + newline;
    assert.match(parse(source), /CodeBlock/);
    const plan = analyzeLayout(source);
    assert.deepEqual(
      plan.fixes.map((f) => [f.line, f.spaces]),
      [
        [11, 6],
        [19, 6],
      ],
    );
    assert.equal(plan.text, fixed);
    assert.doesNotMatch(plan.tree!.toString(), /CodeBlock/);
    assert.equal(analyzeLayout(fixed).fixes.length, 0);
    for (let i = 0; i <= source.length; i++) {
      const at = plan.previewAt(i);
      assert.equal(plan.sourceAt(at), i);
      assert.equal(plan.text[at], source[i]);
    }
    for (const f of plan.fixes) {
      const from = plan.previewAt(f.at) - f.spaces;
      for (let j = 0; j < f.spaces; j++) assert.equal(plan.sourceAt(from + j), f.at);
    }
    assert.deepEqual(plan.pictures.get(11)?.pair, {
      start: 7,
      end: 11,
      share: 40,
      side: 'image-right',
      auto: true,
    });
    assert.equal(plan.pictures.get(19)?.pair?.start, 15);
    assert.equal(plan.pictures.get(25)?.pair, undefined);
    const { elements } = render(source);
    assert.equal(elements.includes('pre'), false);
    assert.equal(elements.filter((x) => x === 'div').length, 2);
    assert.equal(elements.filter((x) => x === 'img').length, 3);
    assert.equal(elements.filter((x) => x === 'strong').length, 5);
  });
}

test('Independent toggles for broken-list recognition and responsive pairing', () => {
  const raw = note.join('\n\n');
  const untouched = analyzeLayout(raw, { ...layoutDefaults, compatibleLists: false });
  assert.equal(untouched.text, raw);
  assert.deepEqual(untouched.fixes, []);
  assert.equal(untouched.previewAt(83), 83);
  assert.equal(untouched.sourceAt(92), 92);
  const blocks = analyzeLayout(raw, { ...layoutDefaults, imageColumns: false });
  assert.equal(blocks.fixes.length, 2);
  assert.equal(blocks.pictures.get(11)?.canPair, true);
  assert.equal(blocks.pictures.get(11)?.pair, undefined);
  const left = analyzeLayout(raw, { ...layoutDefaults, imagePlacement: 'image-left', imageShare: 35 });
  assert.equal(left.pictures.get(11)?.pair?.side, 'image-left');
  assert.equal(left.pictures.get(11)?.pair?.share, 35);
});

test('Never join code, YAML, comments, unrelated lists, inline images, remote files or arbitrary HTML', () => {
  const raw = note.slice(1, 7).join('\n\n');
  for (const example of [
    '~~~sql\n' + raw + '\n~~~',
    '---\n' + raw + '\n---\n正文',
    '%%\n' + raw + '\n%%',
    '<!--\n' + raw + '\n-->',
    '    ' + raw.replaceAll('\n', '\n    '),
    raw + '\n    SELECT * FROM shelf;',
    raw.replace('    - **北区**', '    - shell'),
    raw.replace('    - **东区**', '    - plain'),
    raw.replace('    - **北区**', '    * **北区**'),
    raw.replace(image, 'See ' + image),
    raw.replace(image, image + ' literal'),
    raw.replace(image, '![photo](https://example.org/plan.png)'),
    raw.replace(image, '![file](manual.pdf)'),
    raw.replace(image, '![a](one.png) ![b](two.png)'),
    '普通段落\n\n' + image + '\n\n    - **样例**',
    '# Header\n\n![a](one.png)\n\n    SELECT a FROM t;',
    '    - **样例**\n\n    - **样例二**',
  ]) {
    const plan = analyzeLayout(example);
    assert.equal(plan.text, example, example);
    assert.deepEqual(plan.fixes, [], example);
    assert.ok(![...plan.pictures.values()].some((p) => p.pair), example);
  }
});

test('A real SQL fence below an imported list is preserved', () => {
  const tail = '\n\n~~~mysql\nSELECT 1;\n\n    - **literal**\n~~~\n\n    EXPLAIN SELECT 1;';
  const source = note.join('\n\n') + tail;
  const plan = analyzeLayout(source);
  assert.equal(plan.fixes.length, 2);
  assert.ok(plan.text.endsWith(tail));
  assert.equal(render(source).elements.filter((x) => x === 'pre').length, 2);
});

test('Manual side placement only pairs adjacent text. Standalone and multiple images stay separate', () => {
  const placed = image + pictureTag({ placement: 'image-left', share: 31 });
  for (const preceding of ['段落', '- 1\n- 2', '1. 第一\n2. 第二']) {
    const plan = analyzeLayout(preceding + '\n\n' + placed);
    assert.deepEqual([...plan.pictures.values()][0].pair, {
      start: 1,
      end: preceding.split('\n').length + 2,
      side: 'image-left',
      share: 31,
      auto: false,
    });
  }
  assert.equal(analyzeLayout('Body\n\n' + image).pictures.get(3)?.pair, undefined);
  for (const preceding of ['# 章节', '~~~\ncode\n~~~', image, '![a](a.png) ![b](b.png)']) {
    assert.ok(![...analyzeLayout(preceding + '\n\n' + placed).pictures.values()].some((p) => p.pair));
  }
  const override = note.join('\n\n').replace(image, image + '<!-- mynode-width=260 align=right -->');
  const plan = analyzeLayout(override);
  assert.equal(plan.fixes.length, 2);
  assert.equal(plan.pictures.get(11)?.pair, undefined);
  assert.ok(plan.pictures.get(19)?.pair);
});

test('Read older width tags and consume only recognized, adjacent metadata in the reading view', () => {
  const tag = ' <!-- mynode-width=176 align=center -->';
  const read = readPicture(tag + ' note');
  assert.equal(read.raw, tag);
  assert.equal(read.picture.width, 176);
  assert.equal(read.picture.placement, 'center');
  assert.equal(readPicture('<!-- mynode-width=304 -->').picture.placement, 'left');
  const custom = '<!-- keep -->';
  assert.deepEqual(render(image + tag + custom).raw, [custom]);
  assert.deepEqual(render('text' + tag).raw, [tag.trim()]);
  assert.equal(pictureTag({}), '');
  for (const invalid of ['99999', '101%', '32 share=82', '24 align=sideways', '20 caption=%XZ', '20 bad=x']) {
    assert.equal(readPicture('<!-- mynode-width=' + invalid + ' -->').raw, '');
  }
});

test('Caption metadata round-trips markup, emoji and whitespace without closing a comment', () => {
  const picture = {
    width: 68,
    percent: true,
    placement: 'image-right' as const,
    share: 45,
    caption: '计划 --> <a> 🎨',
  };
  const tag = pictureTag(picture);
  assert.ok(!tag.slice(4, -3).includes('--'));
  assert.ok(!tag.includes('<a>'));
  assert.deepEqual(readPicture(tag).picture, picture);
  assert.equal(readPicture(pictureTag({ caption: '' })).picture.caption, '');
  assert.deepEqual(render('正文\n\n' + image + tag).raw, []);
});

test('Smart sizing respects both explicit units, full width, panoramic images and validated preferences', () => {
  const style = (opts = {}, wide = false) => pictureStyle(opts, layoutDefaults, wide);
  assert.equal(style().maxWidth, 'min(100%, 640px)');
  assert.equal(style({}, true).maxWidth, '100%');
  assert.equal(style({ placement: 'full' }).width, '100%');
  assert.equal(style({ width: 868 }).width, '868px');
  assert.equal(style({ width: 55, percent: true }).width, '55%');
  assert.equal(style({ width: 55, percent: true }).maxWidth, '100%');
  assert.equal(wideImage(320, 100), true);
  assert.equal(wideImage(319, 100), false);
  assert.equal(wideImage(100, 0), false);
  assert.deepEqual(
    normalizeLayout({ imageMax: 0, imageShare: 90, imagePlacement: 'fake' as never }),
    layoutDefaults,
  );
  assert.equal(normalizeLayout({ imageMax: 850 }).imageMax, 850);
});

function mockView(text: string, locked = false) {
  let state = EditorState.create({
    doc: text,
    extensions: [history(), EditorState.lineSeparator.of('\r\n'), EditorState.readOnly.of(locked)],
  });
  return {
    get state() {
      return state;
    },
    dom: { isConnected: true },
    composing: false,
    contentDOM: { dataset: {} },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
}

test('Single repair transaction retains UTF-16 coordinates, CRLF, and undo history', () => {
  const source = note.join('\r\n\r\n');
  const view = mockView(source);
  const review = previewIndentation(view);
  assert.equal(view.state.sliceDoc(), source);
  assert.equal(applyIndentation(view, review), true);
  assert.equal(view.state.sliceDoc(), analyzeLayout(source).text);
  assert.equal(applyIndentation(view, review), false);
  assert.equal(undo(view), true);
  assert.equal(view.state.sliceDoc(), source);
});
test('Read-only notes, new edits and IME composition block stale repair actions', () => {
  const source = note.join('\r\n\r\n');
  const locked = mockView(source, true);
  assert.equal(applyIndentation(locked, previewIndentation(locked)), false);
  const view = mockView(source);
  const review = previewIndentation(view);
  view.contentDOM.dataset.composing = 'true';
  assert.equal(applyIndentation(view, review), false);
  delete view.contentDOM.dataset.composing;
  view.dispatch({ changes: { from: 0, insert: 'x' } });
  assert.equal(applyIndentation(view, review), false);
  assert.equal(view.state.sliceDoc(), 'x' + source);
});

test('The incremental editor tree follows a fresh parse through edits before, within and after a list', () => {
  const lead = Array.from(
    { length: 260 },
    (_, i) => '## Section ' + i + '\n\n' + '**Topic** [Link](a.md)\n\n',
  ).join('');
  const raw = lead + note.join('\n\n') + '\n\n~~~sql\nSELECT 42;\n~~~\n';
  const field = layoutField(layoutDefaults);
  let state = EditorState.create({ doc: raw, extensions: [markdown({ base: markdownLanguage }), field] });
  function verify() {
    const fast = state.field(field).plan;
    const fresh = analyzeLayout(state.doc.toString());
    assert.equal(fast.text, fresh.text);
    assert.deepEqual(fast.pictures, fresh.pictures);
    assert.deepEqual(fast.fixes, fresh.fixes);
    assert.equal(fast.tree?.toString(), fresh.tree?.toString());
    if (fast.tree) assert.equal(fast.tree.toString(), parse(fast.text));
  }
  verify();
  for (const [find, replace] of [
    ['Topic', '📝 Topic'],
    [image, '      ' + image],
    ['**北区**', '北区'],
    ['北区', '**北区**'],
    ['      ' + image, image],
    ['展柜', '展柜与展台'],
    ['出口.webp', '出口.webp "出口"'],
    ['SELECT 42;', 'SELECT 43;'],
  ]) {
    const from = state.doc.toString().indexOf(find);
    assert.ok(from >= 0);
    state = state.update({ changes: { from, to: from + find.length, insert: replace } }).state;
    verify();
  }
  const cached = state.field(field);
  state = state.update({ selection: { anchor: 83 } }).state;
  assert.equal(state.field(field), cached);
});

test('Plain notes and inline pictures skip the extra layout parser', () => {
  for (const raw of ['only text', 'prefix ![icon](icon.png)', '%%\n![comment](a.png)\n%%']) {
    const plan = analyzeLayout(raw, layoutDefaults, () => {
      throw Error('Unneeded parse');
    });
    assert.equal(plan.text, raw);
    assert.equal(plan.fixes.length, 0);
  }
});

test('Legacy unsized right alignment follows nested lists while explicit standalone stays independent', () => {
  const legacy = '<!-- mynode-width=0 align=right -->';
  const source = note.join('\n\n').replace(image, image + legacy);
  const plan = analyzeLayout(source);
  assert.equal(plan.pictures.get(11)?.pair?.side, 'image-right');
  assert.equal(plan.pictures.get(19)?.pair?.side, 'image-right');
  assert.equal(analyzeLayout(plan.text).pictures.get(11)?.pair?.side, 'image-right');
  assert.equal(analyzeLayout('Intro\n\n' + image + legacy).pictures.get(3)?.pair, undefined);
  const explicit = pictureTag({ placement: 'right' });
  assert.equal(readPicture(explicit).picture.placement, 'right');
  assert.equal(analyzeLayout(source.replace(legacy, explicit)).pictures.get(11)?.pair, undefined);
});
