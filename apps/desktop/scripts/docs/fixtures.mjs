// Fictional project data for the public walkthroughs. No user vault is required.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { layoutExample } from './layout.mjs';

export function example(locale) {
  const en = locale === 'en-US';
  const t = (zh, english) => (en ? english : zh);
  const day = (offset = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toLocaleDateString('sv-SE');
  };
  const studio = t('MS工作室', 'MS Studio');
  const release = t('发布计划', 'Release plan');
  const search = t('搜索优化', 'Search design');
  const index = t('索引设计', 'Index design');
  const perf = t('性能基线', 'Benchmarks');
  const guide = t('编辑规范', 'Style guide');
  const mail = t('读者来信', 'Reader mail');
  const ideas = t('选题池', 'Story ideas');
  const example = t('查询示例', 'Query notes');
  const review = t('每周回顾', 'Weekly review');
  const diagram = t('检索流程', 'Search flow');
  const base = t('选题进度', 'Story tracker');
  const todo = t('核对文章中的 SQL 示例', 'Verify the SQL example');
  const task = t('发布本期周刊', 'Publish this issue');
  const reschedule = t('记录首次查询耗时', 'Time the first query');
  const link = (name) => '[[' + name + ']]';
  const headings = en ? ['Column', 'Story', 'Owner', 'Stage'] : ['栏目', '选题', '负责人', '进度'];
  const rows = en
    ? [
        ['Engineering', 'Faster full-text search', 'Mia', 'Review'],
        ['Field notes', 'From query to result', 'Leo', 'Editing'],
        ['Q&A', 'How indexes work', 'Sam', 'Ready'],
      ]
    : [
        ['技术专题', '让全文搜索更快', '林晓', '待校对'],
        ['开发手记', '从查询到结果', '陈默', '编辑中'],
        ['读者问答', '索引如何工作', '苏晴', '已定稿'],
      ];
  const md = {
    [release]: [
      '# ' + t('技术周刊 · 发布手记', 'Engineering Weekly'),
      t('第 12 期　/　MS工作室　#技术周刊', 'Issue 12   /   MS Studio   #engineering'),
      t(
        '本期跟踪一次检索请求，看看索引如何影响搜索速度。',
        'This issue follows a search request from the first keystroke to the results.',
      ),
      '## ' + t('本期选题', 'In this issue'),
      [headings, headings.map(() => '---'), ...rows].map((row) => '| ' + row.join(' | ') + ' |').join('\n'),
      '## ' + t('上线前检查', 'Before publishing'),
      '- [x] ' +
        t('确认封面和署名', 'Confirm cover credits') +
        '\n- [ ] ' +
        t('校对读者来信', 'Proofread reader mail'),
      '## ' + t('编辑笔记', 'Editorial notes'),
      '> ' + t('每个结论都要有可以复现的例子。', 'Give readers a way to reproduce each result.'),
      [search, guide, mail].map(link).join('  ·  '),
      '## ' + t('下一步', 'Next steps'),
      '',
    ].join('\n\n'),
    [search]: [
      '# ' + search,
      t('从慢查询入手，跟踪一次请求的完整路径。', 'Start with a slow query and trace each step of the request.'),
      '## ' + t('排查顺序', 'Investigation'),
      '1. ' +
        t('记录查询计划', 'Capture the query plan') +
        '\n2. ' +
        t('复查 ', 'Check ') +
        link(index) +
        '\n3. ' +
        t('对照 ', 'Compare with ') +
        link(perf),
      '- [ ] ' +
        reschedule +
        ' 📅 ' +
        day() +
        '\n- [ ] ' +
        t('复查长尾查询', 'Review slow queries') +
        ' 📅 ' +
        day(3),
      link(release),
    ].join('\n\n'),
    [index]:
      '# ' +
      index +
      '\n\n' +
      link(search) +
      ' · ' +
      link(perf) +
      '\n\n- [ ] ' +
      t('复查索引字段', 'Review indexed columns') +
      ' 📅 ' +
      day(2) +
      ' #search',
    [guide]:
      '# ' +
      guide +
      '\n\n' +
      link(release) +
      ' · ' +
      link(example) +
      '\n\n- [ ] ' +
      t('统一图表标注', 'Check figure captions') +
      ' 📅 ' +
      day(-1),
    [mail]:
      '# ' +
      mail +
      '\n\n- [ ] ' +
      t('回复全文检索的问题', 'Answer the search question') +
      ' 📅 ' +
      day(1) +
      ' #feedback\n\n' +
      link(ideas) +
      ' · ' +
      link(release),
    [ideas]:
      '# ' +
      ideas +
      '\n\n' +
      link(index) +
      ' · ' +
      link(mail) +
      '\n\n- [ ] ' +
      t('安排下一期采访', 'Schedule the next interview') +
      ' 📅 ' +
      day(5),
    [perf]:
      '# ' +
      perf +
      '\n\n' +
      link(index) +
      '\n\n- [ ] ' +
      t('补齐对照数据', 'Collect comparison data') +
      ' 📅 ' +
      day(1) +
      ' #search',
    [example]:
      '# ' +
      t('查询示例 · 文章归档', 'Query notes · Article archive') +
      '\n\n' +
      t('取出最近发布的文章，核对标题和日期。', 'Check the titles and dates of the ten most recent articles.') +
      '\n\n' +
      '## ' +
      t('查询条件', 'Filters') +
      '\n\n- ' +
      t('仅返回已发布的文章', 'Published articles only') +
      '\n- ' +
      t('按发布时间倒序排列', 'Most recent first') +
      '\n\n',
    [review]: '# ' + review + '\n\n' + link(release),
  };
  const sql =
    '~~~mysql\nSELECT title, published_at\nFROM articles\nWHERE status = 1\nORDER BY published_at DESC\nLIMIT 10;\n~~~\n\n';
  const sub = '## ' + t('最近发布', 'Latest articles') + '\n\n';
  const notes = Object.entries(md);
  // Store real Markdown completion marks in the demo only. Dates exercise the statistics charts.
  const history = Array.from({ length: 42 }, (_, i) => {
    const offset = i < 6 ? i : i < 30 ? 6 + Math.floor((i - 6) * 1.25) : (i - 28) * 23;
    return '- [x] ' + t('完成周刊校对 ', 'Review article ') + String(60 - i) + ' ✅ ' + day(-offset);
  }).join('\n');
  const cards = [
    [
      30,
      60,
      t('01  输入关键词', '01  Search query'),
      t('拆分搜索词，保留原始输入。', 'Tokenize the search terms and keep the original query.'),
      '6',
    ],
    [
      338,
      60,
      t('02  检索索引', '02  Index lookup'),
      t('按关键词检索 SQLite 全文索引。', 'Find candidates in the SQLite full-text index.'),
      '5',
    ],
    [
      338,
      284,
      t('03  排序', '03  Ranking'),
      t('结合标题和正文匹配度排序。', 'Rank matches by title and body text.'),
      '4',
    ],
    [
      30,
      284,
      t('04  展示结果', '04  Results'),
      t('展示匹配片段，点击返回原文。', 'Show a matching passage and jump back to the source.'),
      '3',
    ],
  ];
  const canvas = {
    nodes: cards.map(([x, y, heading, copy, color], i) => ({
      id: 'step' + i,
      type: 'text',
      text: heading + '\n\n' + copy,
      x,
      y,
      width: 238,
      height: 145,
      color,
    })),
    edges: [
      ['right', 'left'],
      ['bottom', 'top'],
      ['left', 'right'],
    ].map(([fromSide, toSide], i) => ({
      id: 'e' + i,
      fromNode: 'step' + i,
      toNode: 'step' + (i + 1),
      fromSide,
      toSide,
    })),
  };
  async function prepare({ root: parent, profile }, group) {
    const root = path.join(parent, studio);
    await mkdir(root);
    const file = (name, text) => writeFile(path.join(root, name), text);
    for (const [i, [name, text]] of notes.entries()) {
      const row = rows[i % rows.length];
      const yaml = ['---', ...[0, 2, 3].map((j) => headings[j] + ': ' + row[j]), '---', ''].join('\n');
      await file(
        name + '.md',
        (group === 'library' ? yaml : '') +
          text +
          (name === review && group === 'statistics' ? '\n\n' + history : ''),
      );
    }
    if (group === 'layout') await layoutExample(root, t);
    if (group === 'library') {
      await file(diagram + '.canvas', JSON.stringify(canvas));
      await file(
        base + '.base',
        'views:\n  - type: table\n    name: ' +
          base +
          '\n    order: [file.basename, note.' +
          headings[0] +
          ', note.' +
          headings[2] +
          ', note.' +
          headings[3] +
          ']\n',
      );
      await mkdir(path.join(root, 'Assets'));
      await file(
        'Assets/' + t('选题', 'Stories') + '.csv',
        [headings, ...rows].map((r) => r.join(',')).join('\n'),
      );
      await file('Assets/' + t('性能对比', 'Timings') + '.csv', 'Query,Before,After\nNotes,128,72\nTasks,96,56');
      await file('Assets/' + t('阅读清单', 'Reading list') + '.txt', [release, search, index].join('\n'));
      await file('Assets/' + t('数据样例', 'Articles') + '.json', JSON.stringify(rows));
    }
    await writeFile(path.join(profile, 'appearance.json'), JSON.stringify({ theme: 'lavender' }));
    await writeFile(path.join(profile, 'workspace.json'), JSON.stringify({ root }));
  }
  return {
    studio,
    release,
    search,
    index,
    example,
    diagram,
    base,
    todo,
    task,
    reschedule,
    sql,
    sub,
    t,
    day,
    prepare,
  };
}
