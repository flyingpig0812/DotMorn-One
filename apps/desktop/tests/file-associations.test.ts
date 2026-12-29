import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  associationLabel,
  registration,
  type AssociationEntry,
  type AssociationStatus,
} from '../src/shared/file-associations.ts';

const row: AssociationEntry = {
  ext: 'canvas',
  state: 'registered',
  detected: true,
  defaultApp: 'Other',
  isDefault: false,
};
const summary = (entries: AssociationEntry[]) => registration({ entries } as AssociationStatus);

test('A candidate does not own the effective default', () => {
  assert.equal(associationLabel(row), '已注册');
  assert.equal(associationLabel({ ...row, isDefault: true }), '已设为默认');
  assert.equal(associationLabel({ ...row, detected: false }), '检测失败');
  assert.equal(associationLabel({ ...row, state: 'broken', isDefault: true }), '关联异常');
});
test('Ownership and repair take precedence over a partial registration', () => {
  assert.equal(summary([row, { ...row, state: 'missing' }]), '部分已注册');
  assert.equal(summary([row, { ...row, state: 'broken' }]), '需要修复');
  assert.equal(summary([{ ...row, state: 'missing' }]), '未注册');
  assert.equal(
    summary([
      { ...row, state: 'other' },
      { ...row, state: 'broken' },
    ]),
    '其他安装实例',
  );
});
