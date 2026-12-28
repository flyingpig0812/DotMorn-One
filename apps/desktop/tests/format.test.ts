import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBytes, noteTitle, isCanvas, localDateTime } from '../src/shared/format.ts';
import { errorMessage, describe } from '../src/shared/errors.ts';
test('各视图保留单位、舍入方式和空时间文案', () => {
  assert.equal(formatBytes(1023), '1023 B');
  assert.equal(formatBytes(1048576, 'backup'), '1024 KiB');
  assert.equal(formatBytes(1048576, 'update'), '1.0 MB');
  assert.equal(formatBytes(1536, 'draft'), '1.5 KiB');
  assert.equal(formatBytes(1536), '2 KiB');
  assert.equal(localDateTime(0, '暂无'), '暂无');
});
test('笔记标题与平台错误保持用户可读', () => {
  assert.equal(noteTitle('A/B.1.MD'), 'B.1');
  assert.ok(isCanvas('a.CANVAS'));
  assert.equal(errorMessage(new Error("Error invoking remote method 'save': Error: busy")), 'busy');
  assert.equal(errorMessage(null, '失败'), '失败');
  assert.match(describe(new Error('EPERM')), /权限/);
});
