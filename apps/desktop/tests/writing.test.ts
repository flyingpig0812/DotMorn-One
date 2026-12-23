import test from 'node:test';
import assert from 'node:assert/strict';
import { findText, jsonLayout, sqlTokens } from '../src/shared/writing.ts';
import { sqlLayout } from '../src/shared/sql-layout.ts';
import { assetFolder } from '../src/shared/library.ts';

test('文内匹配、零宽、仅选区、捕获组和换行', () => {
  const o = { query: '(?=a)', replacement: '!', whole: false, regex: true, exact: false };
  assert.deepEqual(
    findText('AAA', o).map((h) => h.from),
    [0, 1, 2],
  );
  assert.equal(findText('AAA', o, 1, 2).length, 1);
  assert.equal(
    findText('one 1\nONE 2', { ...o, query: '(one) (\\d)', replacement: '$2-$1' })[1].insert,
    '2-ONE',
  );
  assert.equal(findText('abc ab Ab', { ...o, query: 'ab', whole: true, exact: true }).length, 1);
  assert.equal(findText('中\n文', { ...o, query: '中\\n文', regex: false }).length, 1);
  assert.throws(() => findText('abc', { ...o, query: '[' }));
});
test('JSON 只调整空白，保留重复键、长数字和转义', () => {
  const text = String.raw`{"a":-0,"a":99999999999999999999999,"2":1.0e-12,"1":[" x y ","\""]}`;
  assert.equal(jsonLayout(jsonLayout(text), true), text);
  assert.throws(() => jsonLayout('{\n"x":}'), /第 2 行/);
});
test('离线 SQL 排版保留三种方言词元，拒绝无法判断的批次', () => {
  for (const [type, source] of [
    ['mysql', "select id, 'a b' from t where id = 2"],
    ['tsql', 'select top 5 [key] from [table]'],
    ['pgsql', 'select id, name from t -- note\nwhere id > 2'],
  ]) {
    const result = sqlLayout(source, type);
    assert.ok(result.includes('\n'));
    assert.equal(sqlLayout(result, type), result);
  }
  for (const input of ['select 1\nGO', 'DELIMITER //', 'SELECT $$v$$', "select 'abc", 'select (1'])
    assert.throws(() => sqlLayout(input, 'sql'));
});
test('按库的附件目录保留相对路径', () => {
  assert.equal(assetFolder('笔记 1.md', 'here'), '');
  assert.equal(assetFolder('abc/a.md', 'named'), 'abc/a.assets');
  assert.equal(assetFolder('abc/a.md', 'Assets'), 'Assets');
});

test('三种 SQL 方言保留带引号的中文与注释，对不可靠的批次拒绝排版', () => {
  for (const [dialect, unsupported] of [
    ['mysql', 'DELIMITER //'],
    ['sqlserver', 'select 1\nGO'],
    ['postgresql', 'select $tag$语句$tag$'],
  ]) {
    const sample = "select id, '含 空格' as title from t /* 仅排版 */ where name = 'a''b'";
    assert.deepEqual(sqlTokens(sqlLayout(sample, dialect)), sqlTokens(sample));
    assert.throws(() => sqlLayout(unsupported, dialect), /保留原文/);
  }
});
