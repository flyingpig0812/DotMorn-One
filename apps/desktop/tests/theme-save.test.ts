import test from 'node:test';
import assert from 'node:assert/strict';
import { createThemeWriter } from '../src/renderer/features/settings/theme-save.ts';

function deferred() {
  let resolve!: () => void, reject!: (error: Error) => void;
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

test('theme writes are ordered, coalesced and drained on close', async () => {
  const writes: string[] = [];
  const first = deferred();
  const last = deferred();
  const writer = createThemeWriter(value => {
    writes.push(value);
    return writes.length === 1 ? first.promise : last.promise;
  });
  const old = writer.save('light');
  await Promise.resolve();
  let closed = false;
  const closing = writer.flush().then(() => { closed = true; });
  const intermediate = writer.save('dark');
  const recent = writer.save('lavender');
  assert.deepEqual(writes, ['light']);
  first.reject(new Error('obsolete'));
  await Promise.all([old, intermediate]);
  await Promise.resolve();
  assert.deepEqual(writes, ['light', 'lavender']);
  assert.equal(closed, false);
  last.resolve();
  await Promise.all([recent, closing]);
  assert.equal(closed, true);
});

test('latest theme failure is visible and does not poison a retry', async () => {
  let attempts = 0;
  const writer = createThemeWriter(async () => {
    if (++attempts === 1) throw new Error('read-only');
  });
  await assert.rejects(writer.save('dark'), /read-only/);
  await writer.flush();
  await writer.save('light');
  assert.equal(attempts, 2);
});
