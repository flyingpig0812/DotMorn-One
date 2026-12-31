import assert from 'node:assert/strict';
import test from 'node:test';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { maskMetadata, metadataSpans } from '../src/shared/md-mask.ts';
import { codeBody } from '../src/renderer/features/editor/code-content.ts';
import { copyRange } from '../src/renderer/features/editor/markdown-clipboard.ts';
import {
  inlineSpans,
  inlineDefaults,
  initial,
  literalText,
} from '../src/renderer/features/editor/markdown-inline.ts';
import { projectForCopy } from '../src/renderer/features/editor/markdown-projection.ts';
import { layoutDefaults } from '../src/renderer/features/editor/picture-format.ts';
import { layoutField, livePlan, displayCode } from '../src/renderer/features/editor/layout-field.ts';
import { cells, encodeCellPipes, tableProjection } from '../src/renderer/features/editor/table-pipes.ts';
import { extras } from '../src/renderer/features/editor/md-extras.ts';
import type { Options } from '../src/renderer/features/editor/MarkdownSettings.tsx';

const options: Options = {
  ...layoutDefaults,
  ...inlineDefaults,
  toc: true,
  title: 'Contents',
  min: 1,
  max: 6,
  omit: true,
  number: false,
  fold: true,
  active: true,
  wikiToc: false,
  callout: true,
  diagram: true,
  embed: true,
  soft: false,
  list: true,
};

function read(raw: string, overrides: Partial<Options> = {}) {
  const o = { ...options, ...overrides };
  const text = tableProjection(maskMetadata(raw, o.comments)).text;
  return renderToStaticMarkup(
    createElement(ReactMarkdown, {
      children: text,
      remarkPlugins: [[remarkGfm, { singleTilde: false }], remarkMath, [extras, { o, items: [] }]],
    }),
  );
}

const meeting = [
  '> 会议主题：版本检查',
  '>',
  '> 时间：14:29 \\- 15:14（GMT\\+08）',
  '>',
  '> 参会人：@小林@小陈',
  '>',
  '>',
  '',
  '> 请核对',
  '>',
  '>',
  '',
  '# 总结',
].join('\n');
const fence = '\x60\x60\x60';
const sql = "SELECT '%%' AS wildcard, '@张三', 'a\\-b', 't_a_b';";

test('One wrapper per quote, no wrapper for a quoted string inside a code block', () => {
  const field = layoutField(options);
  const doc = meeting + '\n\n' + fence + '\n> literal\n' + fence;
  const s = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), field] });
  assert.equal(s.field(field).wrappers.size, 2);
  const b = s.update({ changes: { from: 0, insert: '> 外层\n> > 内层\n\n' } }).state;
  assert.equal(b.field(field).wrappers.size, 4);
  assert.equal(b.doc.sliceString(b.doc.length - doc.length), doc);
  assert.equal(b.field(field).plan.sourceAt(b.doc.length), b.doc.length);
});

test('Metadata projection is reversible at every offset including CRLF and surrogate pairs', () => {
  const raw = '\ufeff---\r\ntitle: 🎈\r\n---\r\n%%\r\n[hidden](x)\r\n%%\r\nVisible';
  const masked = maskMetadata(raw);
  assert.equal(masked.length, raw.length);
  assert.equal(masked.indexOf('Visible'), raw.indexOf('Visible'));
  assert.equal(metadataSpans(raw).length, 2);
  assert.equal(metadataSpans(raw, false).length, 1);
  assert.equal(masked.includes('hidden'), false);
  assert.deepEqual(masked.match(/\r?\n/g), raw.match(/\r?\n/g));
  assert.equal(maskMetadata('a \\%% b %% tail'), 'a \\%% b %% tail');
});

test('Code controls cannot expose the contents of a hidden comment', () => {
  const doc = '%%\n' + fence + '\n' + sql + '\n' + fence + '\n%%\nBody';
  const state = EditorState.create({ doc, extensions: [layoutField(options)] });
  assert.equal(state.facet(livePlan)!.hidden.length, 1);
  assert.doesNotMatch(copyRange(doc, 0, doc.length).plain, /SELECT/);
  const after = state.update({ changes: { from: 0, to: 2, insert: '' } }).state;
  assert.equal(after.facet(livePlan)!.hidden.length, 0);
  assert.match(after.doc.toString(), /SELECT/);
});

for (const [label, prefix, indent] of [
  ['plain', '', ''],
  ['quoted', '> ', '> '],
  ['list', '- ', '  '],
  ['sublist', '- - ', '    '],
  ['nested quote', '> > ', '> > '],
]) {
  test('Protected code, CRLF, longer closing fence and exact copy in ' + label, () => {
    for (const eol of ['\n', '\r\n']) {
      const raw = [
        prefix + fence + 'sql',
        indent + sql,
        indent + '  SELECT 2;',
        indent + fence + '\x60',
        '',
        'After %%comment%%',
      ].join(eol);
      const tree = markdownLanguage.parser.parse(raw);
      let copied = '';
      tree.iterate({
        enter(n) {
          if (n.name === 'FencedCode') copied = codeBody(n.node, (a, b) => raw.slice(a, b));
        },
      });
      const expected = sql + eol + '  SELECT 2;';
      assert.equal(copied, expected);
      assert.ok(maskMetadata(raw).includes(sql));
      assert.ok(!maskMetadata(raw).includes('comment'));
      const result = copyRange(raw, 0, raw.length);
      assert.equal(result.markdown, raw);
      assert.ok(result.plain.startsWith(expected), JSON.stringify(result.plain));
    }
  });
}

test('Indented code keeps indentation belonging to the query, including empty lines', () => {
  for (const prefix of ['    ', '>     ', '\t']) {
    const src = prefix + sql + '\n' + prefix + '  next';
    const copied = copyRange(src, 0, src.length);
    assert.equal(copied.plain, sql + '\n  next');
    assert.equal(copied.markdown, src);
  }
});

test('Quoted meeting metadata, escaped punctuation and soft or explicit line breaks', () => {
  const html = read(meeting);
  assert.equal((html.match(/<blockquote>/g) ?? []).length, 2);
  assert.ok(html.includes('14:29 - 15:14（GMT+08）'));
  assert.equal((html.match(/class="dt-mention"/g) ?? []).length, 2);
  assert.equal(copyRange(meeting, 0, meeting.length).markdown, meeting);
  assert.equal(literalText('D:\\Notes\\a\\-1\\.md'), 'D:\\Notes\\a-1.md');
  assert.match(read('> A\n> B'), /A<br\/>\s*B/);
  assert.ok(!read('A\nB').includes('<br'));
  assert.ok(read('A\nB', { soft: true }).includes('<br'));
  assert.match(read('A<br>B'), /A<br\/>\s*B/);
  assert.match(read('<script>raw</script>'), /&lt;script&gt;/);
});

test('Literal punctuation, operators, time ranges and inline code survive both paths', () => {
  const plain = 'a == b && c == d, a==b||c==d, a^2+b^2, 2^10 和 2^16, 9~10 和 12~13';
  assert.deepEqual(inlineSpans(plain), []);
  const sample = '\\==原样== \\^示例\\^ \\~保留\\~ ==**高亮**==';
  const html = read(sample);
  assert.ok(html.includes('==原样== ^示例^ ~保留~ <mark><strong>高亮</strong></mark>'), html);
  assert.equal(copyRange(sample, 0, sample.length).plain, '==原样== ^示例^ ~保留~ 高亮');
  assert.match(read('x^2^ ~old~ ~~removed~~'), /x<sup>2<\/sup> <del>old<\/del> <del>removed<\/del>/);
  assert.ok(read('H~2~O', { subscript: true }).includes('H<sub>2</sub>O'));
  assert.ok(!read('==文字==', { highlight: false }).includes('<mark>'));
  assert.ok(read('价格 $5 到 $10 和 $x^2$').includes('价格 $5 到 $10'));
  assert.equal(inlineSpans('$x^2+y^2=z^2$')[0].tag, 'math');
});

test('Mention badges are opt-out and never link identities or match code, email, or URLs', () => {
  const raw =
    '参会人：@小林@小陈，@Sam @Alex a@b.com https://example.com/@user @@ROWCOUNT \\@literal \x60@code\x60';
  const html = read(raw);
  assert.equal((html.match(/class="dt-mention"/g) ?? []).length, 4, html);
  assert.equal(initial('林'), '林');
  assert.equal(initial('sam'), 'S');
  assert.ok(!html.includes('<img'));
  assert.ok(!read(raw, { mentionAvatars: false }).includes('data-initial'));
  assert.ok(read(raw, { mentions: false }).includes('@小林@小陈'));
  assert.ok(copyRange(raw, 0, raw.length).plain.includes('@小林@小陈'));
});

test('Callout titles allow rich inline text, retain body and respect escaped markers', () => {
  const source = '> [!TIP]- **重要** \x60SQL\x60\n> 正文\n> - 第二项';
  const html = read(source);
  assert.match(html, /data-title="重要 SQL"/);
  assert.ok(html.includes('正文') && html.includes('第二项'));
  assert.ok(!read('> \\[!TIP\\] 提示\n> 正文').includes('data-callout'));
  assert.ok(!read(source, { callout: false }).includes('data-callout'));
});

test('Plain brackets, reference labels, picture links and nested styles copy without destinations', () => {
  const raw = '[普通] arr[0] [**文档**][ref] [![图](pic.png)](memo.md) [[Path|显示]]\n\n[ref]: index.md "标题"';
  const copy = copyRange(raw, 0, raw.length);
  assert.equal(copy.plain.trim(), '[普通] arr[0] 文档 图 显示');
  assert.equal(copy.markdown, raw);
  const cat = projectForCopy(raw, markdownLanguage.parser.parse(raw), inlineDefaults);
  assert.equal(cat.refs.get('ref')?.href, 'index.md');
  const start = raw.indexOf('文档');
  assert.equal(copyRange(raw, start, start + 2).markdown, '[**文档**][ref]');
});

test('GFM table pipe projection round-trips positions and skips unrelated paragraphs and fenced code', () => {
  const table = '| \x60a|b\x60 | name |\n|---|---|\n| \x60c|d\x60 | user_name_cn |';
  const raw = 'abc \x60a|b\x60\n\n' + table + '\n\n' + fence + '\n' + table + '\n' + fence;
  const p = tableProjection(raw);
  assert.equal(p.text.length, raw.length + 2);
  for (let i = 0; i <= raw.length; i++) assert.equal(p.sourceAt(p.previewAt(i)), i);
  assert.equal(tableProjection(p.text).text, p.text);
  assert.equal(cells('| \x60a|b\x60 | next |').length, 2);
  assert.equal(encodeCellPipes('foo|bar \\| \x60a|b\x60'), 'foo\\|bar \\| \x60a\\|b\x60');
  const html = read(table);
  assert.ok(
    html.includes('<code>a|b</code>') && html.includes('<code>c|d</code>') && html.includes('user_name_cn'),
  );
  const copy = copyRange(table, 0, table.length);
  assert.equal(copy.markdown, table);
  assert.ok(copy.plain.includes('a|b') && copy.plain.includes('c|d'));
});
test('Copy buttons follow the displayed structure after a figure, not the original misplaced indentation', () => {
  const doc =
    '- **分类**\n\n    - **条目 A**\n\n        - 甲\n\n        - 乙\n\n![插图](sample.png)\n\n    - **条目 B**\n\n        - 丙';
  const state = EditorState.create({
    doc,
    extensions: [markdown({ base: markdownLanguage }), layoutField(options)],
  });
  const plan = state.facet(livePlan)!;
  assert.ok(plan.fixes.length);
  assert.equal(displayCode(plan, 'CodeBlock', doc.indexOf('- **条目 B')), false);
  assert.equal(displayCode(undefined, 'CodeBlock', 0), false);
});
