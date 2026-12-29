import test from 'node:test';
import assert from 'node:assert/strict';
import type { TaskItem } from '../src/shared/contracts.ts';
import { serializeTasks } from '../src/renderer/features/tasks/task-export.ts';
import { parseTasks } from '../src/shared/task-import.ts';

test('任务导出保留 CSV 转义、BOM、Markdown 元数据和 JSON 字段', () => {
  const rows = [
    { text: '"a,b"', completed: true, path: '笔记.md', priority: 'high', project: '研发', dueDate: null },
  ] as TaskItem[];
  const csv = serializeTasks(rows, 'csv');
  assert.equal(csv.text.charCodeAt(0), 0xfeff);
  assert.equal(csv.text.split('\r\n')[1], '"""a,b""",,high,研发,true,笔记.md');
  const parsed = parseTasks(csv.text);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.entries[0], {
    text: '"a,b"', completed: true, priority: 'high', project: '研发', dueDate: null,
  });
  assert.equal(serializeTasks(rows, 'markdown').text, '- [x] "a,b" ⏫ #项目/研发\n');
  assert.deepEqual(JSON.parse(serializeTasks(rows, 'json').text), rows);
});
