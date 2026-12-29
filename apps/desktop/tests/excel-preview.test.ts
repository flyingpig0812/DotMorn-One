import test from 'node:test';
import assert from 'node:assert/strict';
import { addMerge, numberFormat, pageCell, type Merges } from '../src/renderer/features/attachments/excel-preview.ts';

test('Excel 内置日期、时间和日期时间分别显示，保留午夜和百分比', () => {
  const format = (id: number, n: number) => numberFormat(id, undefined, false)!(n);
  assert.equal(format(14, 45292), '2024-01-01');
  assert.equal(format(18, 0), '12:00 AM');
  assert.equal(format(19, 0.75), '06:00:00 PM');
  assert.equal(format(20, 0.5), '12:00');
  assert.equal(format(21, 0.75), '18:00:00');
  assert.equal(format(22, 45292.5), '2024-01-01 12:00');
  assert.equal(format(46, 1.5), '36:00:00');
  assert.equal(format(10, 0.125), '12.50%');
  assert.equal(format(14, 59), '1900-02-28');
  assert.equal(format(14, 60), '1900-02-29');
  assert.equal(format(14, 61), '1900-03-01');
  assert.equal(numberFormat(14, undefined, true)!(0), '1904-01-01');
});

test('常用自定义时间格式不受系统时区影响，文本单位不改写为日期', () => {
  assert.equal(numberFormat(164, 'yyyy-mm-dd hh:mm:ss', false)!(45292 + 3661 / 86400), '2024-01-01 01:01:01');
  assert.equal(numberFormat(165, 'hh:mm:ss', false)!(0), '00:00:00');
  assert.equal(numberFormat(166, '[Red]0.00 "days"', false), undefined);
  assert.equal(numberFormat(0, undefined, false), undefined);
});

test('跨页合并分别裁剪行数、复用原始值，保留右侧列、空白尾行和筛选结果', () => {
  const spans: Merges = new Map();
  const rows: string[][] = [];
  rows[99] = ['分组', '', '右侧'];
  rows[100] = ['', '', '次页'];
  addMerge(spans, rows, 99, 0, 101, 1);
  assert.equal(rows.length, 102);
  assert.equal(rows[101].length, 2);
  assert.deepEqual(pageCell(rows, spans, 99, 0, false), { value: '分组', rowSpan: 1, colSpan: 2 });
  assert.deepEqual(pageCell(rows, spans, 100, 0, false), { value: '分组', rowSpan: 2, colSpan: 2 });
  assert.equal(pageCell(rows, spans, 100, 1, false), null);
  assert.equal(pageCell(rows, spans, 101, 0, false), null);
  assert.equal(pageCell(rows, spans, 100, 2, false)?.value, '次页');
  assert.deepEqual(pageCell(rows, spans, 101, 0, true), { value: '分组', rowSpan: 1, colSpan: 2 });
  addMerge(spans, rows, 99, 2, 999999, 200);
  assert.equal(spans.size, 6);
  assert.equal(rows.length, 102);
});
