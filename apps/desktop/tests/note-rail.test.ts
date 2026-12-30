import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultPins, movePin, railIds, togglePin, type RailId } from '../src/shared/note-rail.ts';
import { cleanLayout, initialLayout, preferenceFile, withPins } from '../src/shared/preferences.ts';

test('new profiles show four shortcuts and the permanent More menu', () => {
  assert.deepEqual(cleanLayout({}).pinnedRail, ['newNote', 'daily', 'graph', 'attachments']);
  assert.equal(railIds.length, 10);
  assert.deepEqual(cleanLayout(initialLayout), initialLayout);
});

test('legacy exclusions are respected on upgrade, even for the split New Note button', () => {
  const old = {rail: ['新建笔记', '今天的日记', 'graph', '白板', '不认识的工具']};
  const migrated = cleanLayout(old);
  assert.deepEqual(migrated.pinnedRail, ['attachments']);
  assert.deepEqual(cleanLayout(migrated), migrated);
  const pinned = withPins(migrated, togglePin(migrated.pinnedRail, 'daily'));
  assert.deepEqual(cleanLayout(pinned).pinnedRail, ['attachments', 'daily']);
  assert.deepEqual(cleanLayout(withPins(migrated, [...defaultPins])).pinnedRail, defaultPins);
  assert.equal(old.rail.length, 5);
});

test('pin, unpin, reorder, and export preserve other preferences and an intentionally empty rail', () => {
  const layout = cleanLayout({width: '舒适', dense: true, omit: ['undo']});
  const pinned = togglePin(layout.pinnedRail, 'canvas');
  const pins = movePin(pinned, 'canvas', 1);
  assert.deepEqual(pins, ['newNote', 'canvas', 'daily', 'graph', 'attachments']);
  assert.deepEqual(movePin(pins, 'canvas', 4), pinned);
  assert.deepEqual(togglePin(pins, 'canvas'), defaultPins);
  assert.deepEqual(layout.pinnedRail, defaultPins);
  for (const pinsToSave of [pins, []]) {
    const expected = withPins(layout, pinsToSave);
    const saved = {version: 1, layout: expected, theme: 'dark', keys: {}};
    assert.deepEqual(preferenceFile(JSON.parse(JSON.stringify(saved))).layout, expected);
  }
});

test('invalid, duplicate and inherited IDs cannot create controls or affect unrelated settings', () => {
  const load = (pinnedRail: unknown) => preferenceFile({
    version: 1, theme: 'light', keys: {}, layout: {pinnedRail},
  }).layout.pinnedRail;
  assert.deepEqual(load(['__proto__', 'toString', 'tasks', '../secret', null, {}, ['canvas']]), defaultPins);
  assert.deepEqual(load(['bases', '数据库', 'unknown', 'newNote', '今天的日记']), ['bases', 'newNote', 'daily']);
  assert.deepEqual(load({}), defaultPins);
  const pins: RailId[] = ['daily', 'maintenance'];
  for (const index of [-1, 2, 0, NaN, 1.5]) assert.equal(movePin(pins, 'daily', index), pins);
  assert.equal(movePin(pins, 'graph', 0), pins);
});
