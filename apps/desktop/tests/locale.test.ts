import {messagePatterns} from '../src/i18n/messages.ts';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {preference, resolveLocale} from '../src/i18n/detection.ts';
import {setFormatLocale, weekday, month, number} from '../src/i18n/format.ts';

test('language negotiation preserves fixed choices, regions and script overrides', () => {
  for (const tag of ['zh-HK', 'zh-Hant', 'zh_TW', 'zh-Hant-SG', 'zh-MO'])
    assert.equal(resolveLocale('system', tag), 'zh-TW');
  for (const tag of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans-HK'])
    assert.equal(resolveLocale('system', tag), 'zh-CN');
  for (const tag of ['en-GB', 'ja', 'de', '']) assert.equal(resolveLocale('system', tag), 'en-US');
  assert.equal(resolveLocale('zh-TW', 'en-GB'), 'zh-TW');
  assert.equal(preference(undefined, true), 'zh-CN');
  assert.equal(preference(undefined, false), 'system');
  assert.equal(preference('system', true), 'system');
  assert.equal(preference('__proto__', false), 'system');
});
test('calendar display uses local time and never edits stored dates', () => {
  setFormatLocale('en-US');
  assert.equal(weekday(1), 'Mon');
  assert.equal(month(11), 'Dec');
  assert.equal(number(1234), '1,234');
  setFormatLocale('zh-TW');
  assert.match(weekday(1, 'long'), /一/);
  setFormatLocale('zh-CN');
});

test('native messages match whole templates and preserve names and paths', () => {
  const match = messagePatterns({
    general: '已恢复 {{v0}}',
    draft: '已恢复 {{v0}} 条草稿',
    progress: '正在同步 {{v0}} / {{v1}}',
    changed: '{{v0}} 已变化，请重新预览',
    updated: '已成功更新至 v{{v0}}.',
  });
  assert.deepEqual(match('正在同步 2 / 4'), {key: 'progress', values: {v0:'2',v1:'4'}});
  assert.deepEqual(match('设置/任务.md 已变化，请重新预览'), {key:'changed', values: {v0:'设置/任务.md'}});
  assert.equal(match('已恢复 3 条草稿')?.key, 'draft');
  assert.equal(match('笔记/设置.md'), undefined);
  assert.equal(match('已成功更新至 v1X'), undefined);
  assert.equal(match('已成功更新至 v1.')?.key, 'updated');
});

test('database and save notices localize whole templates without changing user fields', () => {
  const services = JSON.parse(readFileSync(new URL('../src/i18n/locales/zh-CN/service.json',import.meta.url),'utf8'));
  const match = messagePatterns(services);
  for (const [label, key] of [['计数', 'summaryCount'], ['平均', 'summaryAvg'], ['最小', 'summaryMin'],
    ['最大', 'summaryMax'], ['求和', 'summarySum']]) {
    assert.deepEqual(match(label + ' 12.34'), {key, values: {v0: '12.34'}});
  }
  assert.deepEqual(match('无法根据「设置」处理 任务/高.md 的 YAML 属性。'), {
    key: 'basePropertyYaml', values: {v0:'设置',v1:'任务/高.md'},
  });
  assert.equal(match('草稿写入失败 · disk full')?.key, 'draftWriteReason');
  assert.equal(match('公式语法错误，预期 end。')?.key, 'formulaExpected');
  assert.equal(match('我的平均 12.34'), undefined);
});
