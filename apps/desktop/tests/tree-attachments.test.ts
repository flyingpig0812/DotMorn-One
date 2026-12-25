import test from 'node:test';
import assert from 'node:assert/strict';
import type { Entry } from '../src/shared/contracts.ts';
import { changeTreeFilter as change, defaultTreeFilter as initial, filterTreeAttachments as filter,
  normalizeTreeFilter, treeType, treeTypes, type TreeType } from '../src/shared/tree-attachments.ts';

test('文件树按文件扩展名分为 11 类，代码、配置和笔记分开', () => {
  const samples: Record<TreeType, string[]> = {
    image: ['png', 'SVG'], document: ['docx', 'PDF'], sheet: ['xlsx', 'csv'],
    audio: ['mp3'], video: ['mp4'], archive: ['7z', 'zip'],
    code: ['sql', 'TS', 'bat', 'py', 'vue'], text: ['log', 'txt', 'json', 'YAML', 'ini'],
    canvas: ['canvas'], base: ['base'], other: ['xmind', 'sqlite'],
  };
  assert.equal(treeTypes.length, 11);
  for (const kind of treeTypes) {
    for (const ext of samples[kind]) assert.equal(treeType('客户.md/需求.v2.' + ext), kind);
  }
  assert.equal(treeType('图.png.MD'), 'md');
});

test('关闭附件时保留嵌套目录与空目录，筛选不改变原始文件树', () => {
  const file = (path: string) => ({ name: path.split('/').at(-1)!, path });
  const tree: Entry[] = [
    { ...file('项目'), children: [
      { ...file('项目/图集'), children: [file('项目/图集/1.png')] },
      file('项目/主题.MD'), file('项目/人资.sql'), file('项目/索引.base'),
    ] },
    { ...file('空目录'), children: [] }, file('图.canvas'), file('文本.txt'),
  ];
  const original = structuredClone(tree);
  const notes = filter(tree, initial);
  assert.deepEqual(notes.map(f => f.name), ['项目', '空目录']);
  assert.deepEqual(notes[0].children?.map(f => f.name), ['图集', '主题.MD']);
  assert.deepEqual(notes[0].children?.[0].children, []);
  const selected = filter(tree, { enabled: true, types: ['code', 'canvas'] });
  assert.deepEqual(selected.map(f => f.name), ['项目', '空目录', '图.canvas']);
  assert.deepEqual(selected[0].children?.map(f => f.name), ['图集', '主题.MD', '人资.sql']);
  assert.deepEqual(filter(tree, change(initial, 'toggle')), original);
  assert.deepEqual(tree, original);
});

test('切换保留偏好，清空后点总开关恢复全部，勾选单项启用过滤', () => {
  const none = change(initial, 'clear');
  assert.deepEqual(none, { enabled: false, types: [] });
  const selected = change(change(none, 'image'), 'code');
  assert.deepEqual(selected, { enabled: true, types: ['image', 'code'] });
  const off = change(selected, 'toggle');
  assert.equal(off.enabled, false);
  assert.deepEqual(change(off, 'toggle'), selected);
  assert.deepEqual(change(off, 'sheet'), { enabled: true, types: ['image', 'sheet', 'code'] });
  assert.deepEqual(change(change(selected, 'image'), 'code'), none);
  assert.deepEqual(change(none, 'toggle'), change(initial, 'all'));
  assert.deepEqual(normalizeTreeFilter({enabled:true, types:['sheet','sheet']}), {enabled:true, types:['sheet']});
});
